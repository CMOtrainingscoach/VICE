import { createHash, randomBytes } from "node:crypto";

const GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO = "https://www.googleapis.com/oauth2/v2/userinfo";
const BLOGGER_API = "https://www.googleapis.com/blogger/v3";

const SCOPES = [
  "https://www.googleapis.com/auth/blogger",
  "https://www.googleapis.com/auth/userinfo.email",
].join(" ");

export type BloggerPublicStatus = {
  connected: boolean;
  status: string;
  accountEmail: string;
  blogId: string | null;
  blogName: string | null;
  blogUrl: string | null;
  defaultPostLocation: BloggerPostLocation | null;
  lastError: string;
  updatedAt?: string;
};

export type BloggerBlog = {
  id: string;
  name: string;
  url: string;
};

export type BloggerPostLocation = {
  name: string;
  lat?: number;
  lng?: number;
};

export type BloggerPostSnapshot = {
  postId: string;
  url: string;
  status: string;
  published: string;
  location: BloggerPostLocation | null;
};

export type BloggerSecrets = {
  accessToken: string;
  refreshToken: string;
  tokenExpiresAt: string | null;
  metadata: Record<string, unknown>;
  accountEmail: string;
};

function appUrl() {
  return (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
}

/** Basis-URL voor OAuth: bij voorkeur het echte request-origin (Vercel/lokaal). */
export function resolveAppBaseUrl(requestOrigin?: string | null) {
  const fromRequest = (requestOrigin ?? "").replace(/\/$/, "");
  if (fromRequest.startsWith("http://") || fromRequest.startsWith("https://")) {
    return fromRequest;
  }
  return appUrl();
}

export function bloggerConfigured() {
  return Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim());
}

export function bloggerRedirectUri(baseUrl?: string) {
  return `${(baseUrl ?? appUrl()).replace(/\/$/, "")}/api/integrations/blogger/callback`;
}

export function createOAuthState(tenantId: string) {
  const nonce = randomBytes(16).toString("hex");
  const payload = `${tenantId}.${nonce}.${Date.now()}`;
  const sig = createHash("sha256")
    .update(`${payload}.${process.env.GOOGLE_CLIENT_SECRET ?? "vice"}`)
    .digest("hex")
    .slice(0, 24);
  return `${payload}.${sig}`;
}

export function parseOAuthState(state: string): { tenantId: string } | null {
  const parts = state.split(".");
  if (parts.length !== 4) return null;
  const [tenantId, nonce, ts, sig] = parts;
  if (!tenantId || !nonce || !ts || !sig) return null;
  const age = Date.now() - Number(ts);
  if (!Number.isFinite(age) || age < 0 || age > 15 * 60 * 1000) return null;
  const payload = `${tenantId}.${nonce}.${ts}`;
  const expected = createHash("sha256")
    .update(`${payload}.${process.env.GOOGLE_CLIENT_SECRET ?? "vice"}`)
    .digest("hex")
    .slice(0, 24);
  if (expected !== sig) return null;
  return { tenantId };
}

export function buildBloggerAuthUrl(state: string, redirectUri?: string) {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID ?? "",
    redirect_uri: redirectUri ?? bloggerRedirectUri(),
    response_type: "code",
    scope: SCOPES,
    access_type: "offline",
    prompt: "consent",
    state,
  });
  return `${GOOGLE_AUTH}?${params.toString()}`;
}

export async function exchangeBloggerCode(code: string, redirectUri?: string) {
  const body = new URLSearchParams({
    code,
    client_id: process.env.GOOGLE_CLIENT_ID ?? "",
    client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
    redirect_uri: redirectUri ?? bloggerRedirectUri(),
    grant_type: "authorization_code",
  });
  const res = await fetch(GOOGLE_TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const json = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !json.access_token) {
    throw new Error(json.error_description || json.error || "Google tokenuitwisseling mislukt");
  }
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token ?? "",
    expiresIn: json.expires_in ?? 3600,
  };
}

export async function refreshBloggerAccessToken(refreshToken: string) {
  const body = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID ?? "",
    client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });
  const res = await fetch(GOOGLE_TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const json = (await res.json()) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !json.access_token) {
    throw new Error(json.error_description || json.error || "Google token vernieuwen mislukt");
  }
  return {
    accessToken: json.access_token,
    expiresIn: json.expires_in ?? 3600,
  };
}

export async function fetchGoogleAccountEmail(accessToken: string) {
  const res = await fetch(GOOGLE_USERINFO, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return "";
  const json = (await res.json()) as { email?: string };
  return String(json.email ?? "");
}

export async function listBloggerBlogs(accessToken: string): Promise<BloggerBlog[]> {
  const res = await fetch(`${BLOGGER_API}/users/self/blogs`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const json = (await res.json()) as {
    items?: Array<{ id?: string; name?: string; url?: string }>;
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(json.error?.message || "Blogger-blogs ophalen mislukt");
  }
  return (json.items ?? [])
    .filter((item) => item.id)
    .map((item) => ({
      id: String(item.id),
      name: String(item.name ?? "Blog"),
      url: String(item.url ?? ""),
    }));
}

function bloggerLocationPayload(location?: BloggerPostLocation | null): Record<string, unknown> | undefined {
  const name = location?.name?.trim();
  if (!name) return undefined;
  const payload: Record<string, unknown> = { name };
  if (typeof location?.lat === "number" && Number.isFinite(location.lat)) payload.lat = location.lat;
  if (typeof location?.lng === "number" && Number.isFinite(location.lng)) payload.lng = location.lng;
  return payload;
}

export async function getBloggerPost(input: {
  accessToken: string;
  blogId: string;
  postId: string;
}): Promise<BloggerPostSnapshot> {
  const res = await fetch(
    `${BLOGGER_API}/blogs/${encodeURIComponent(input.blogId)}/posts/${encodeURIComponent(input.postId)}`,
    { headers: { Authorization: `Bearer ${input.accessToken}` } },
  );
  const json = (await res.json()) as {
    id?: string;
    url?: string;
    status?: string;
    published?: string;
    location?: { name?: string; lat?: number; lng?: number };
    error?: { message?: string };
  };
  if (!res.ok || !json.id) {
    throw new Error(json.error?.message || "Blogger-post ophalen mislukt");
  }
  const loc = json.location;
  const location =
    loc?.name?.trim()
      ? {
          name: loc.name.trim(),
          ...(typeof loc.lat === "number" ? { lat: loc.lat } : {}),
          ...(typeof loc.lng === "number" ? { lng: loc.lng } : {}),
        }
      : null;
  return {
    postId: String(json.id),
    url: String(json.url ?? ""),
    status: String(json.status ?? ""),
    published: String(json.published ?? ""),
    location,
  };
}

export async function publishBloggerPost(input: {
  accessToken: string;
  blogId: string;
  title: string;
  content: string;
  isDraft?: boolean;
  location?: BloggerPostLocation | null;
}) {
  const body: Record<string, unknown> = {
    kind: "blogger#post",
    title: input.title,
    content: input.content,
  };
  const location = bloggerLocationPayload(input.location);
  if (location) body.location = location;

  const res = await fetch(`${BLOGGER_API}/blogs/${encodeURIComponent(input.blogId)}/posts/?isDraft=${input.isDraft ? "true" : "false"}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${input.accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as {
    id?: string;
    url?: string;
    error?: { message?: string };
  };
  if (!res.ok || !json.id) {
    throw new Error(json.error?.message || "Publiceren naar Blogger mislukt");
  }
  return {
    postId: String(json.id),
    url: String(json.url ?? ""),
  };
}

export async function updateBloggerPost(input: {
  accessToken: string;
  blogId: string;
  postId: string;
  title: string;
  content: string;
  location?: BloggerPostLocation | null;
  /** Behoud geplande publicatiedatum bij content-updates (RFC 3339). */
  preservePublished?: string | null;
}) {
  const body: Record<string, unknown> = {
    kind: "blogger#post",
    id: input.postId,
    title: input.title,
    content: input.content,
  };
  const location = bloggerLocationPayload(input.location);
  if (location) body.location = location;
  if (input.preservePublished?.trim()) body.published = input.preservePublished.trim();

  const res = await fetch(
    `${BLOGGER_API}/blogs/${encodeURIComponent(input.blogId)}/posts/${encodeURIComponent(input.postId)}`,
    {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${input.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    },
  );
  const json = (await res.json()) as {
    id?: string;
    url?: string;
    error?: { message?: string };
  };
  if (!res.ok || !json.id) {
    throw new Error(json.error?.message || "Blogger-post bijwerken mislukt");
  }
  return {
    postId: String(json.id),
    url: String(json.url ?? ""),
  };
}

/** Publiceer een concept-post nu of op een gepland moment. */
export async function publishOrScheduleBloggerPost(input: {
  accessToken: string;
  blogId: string;
  postId: string;
  publishDate?: string | null;
}) {
  const params = new URLSearchParams();
  if (input.publishDate?.trim()) params.set("publishDate", input.publishDate.trim());
  const suffix = params.toString() ? `?${params.toString()}` : "";
  const res = await fetch(
    `${BLOGGER_API}/blogs/${encodeURIComponent(input.blogId)}/posts/${encodeURIComponent(input.postId)}/publish${suffix}`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${input.accessToken}` },
    },
  );
  const json = (await res.json()) as {
    id?: string;
    url?: string;
    published?: string;
    error?: { message?: string };
  };
  if (!res.ok || !json.id) {
    throw new Error(json.error?.message || "Blogger-post plannen/publiceren mislukt");
  }
  return {
    postId: String(json.id),
    url: String(json.url ?? ""),
    published: String(json.published ?? ""),
  };
}

/**
 * Upload naar dezelfde Blogger-foto-opslag als de web-editor
 * (resulteert in permanente *.googleusercontent.com / *.bp.blogspot.com URLs).
 * Dit endpoint is wat Blogger UI gebruikt; niet gedocumenteerd in Blogger API v3.
 */
export async function uploadBloggerPhoto(input: {
  accessToken: string;
  bytes: Uint8Array;
  mimeType: string;
  fileName: string;
}): Promise<string> {
  const size = input.bytes.byteLength;
  if (size <= 0) throw new Error("Lege afbeelding kan niet naar Blogger.");
  const mime = input.mimeType || "image/png";
  const fileName = input.fileName.replace(/[^\w.\-]+/g, "_") || `vice-${Date.now()}.png`;

  const sessionBody = {
    protocolVersion: "0.8",
    createSessionRequest: {
      fields: [
        { external: { name: "file", filename: fileName, put: {}, size } },
        { inlined: { name: "title", content: fileName, contentType: "text/plain" } },
        { inlined: { name: "addtime", content: String(Date.now()), contentType: "text/plain" } },
        { inlined: { name: "onepick_version", content: "v2", contentType: "text/plain" } },
        { inlined: { name: "onepick_host_id", content: "10", contentType: "text/plain" } },
        { inlined: { name: "onepick_host_usecase", content: "RichEditor", contentType: "text/plain" } },
        { inlined: { name: "album_mode", content: "permanent", contentType: "text/plain" } },
        { inlined: { name: "silo_id", content: "3", contentType: "text/plain" } },
      ],
    },
  };

  const startRes = await fetch("https://docs.google.com/upload/blogger/photos/resumable?authuser=0", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${input.accessToken}`,
      "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
      "X-Goog-Upload-Command": "start",
      "X-Goog-Upload-Header-Content-Length": String(size),
      "X-Goog-Upload-Header-Content-Type": mime,
      "X-Goog-Upload-Protocol": "resumable",
    },
    body: JSON.stringify(sessionBody),
  });

  const startText = await startRes.text();
  if (!startRes.ok || startText.includes("AUTH_REQUIRED")) {
    throw new Error("Blogger-foto-upload starten mislukt. Koppel Google Blogger opnieuw.");
  }

  const uploadUrl = startRes.headers.get("x-goog-upload-url") || startRes.headers.get("X-Goog-Upload-URL");
  if (!uploadUrl) {
    throw new Error("Blogger gaf geen upload-URL terug voor de afbeelding.");
  }

  const uploadRes = await fetch(uploadUrl, {
    method: "POST",
    headers: {
      "Content-Type": mime,
      "X-Goog-Upload-Command": "upload, finalize",
      "X-Goog-Upload-Offset": "0",
      Origin: "https://docs.google.com",
      Referer: "https://docs.google.com/",
    },
    body: Buffer.from(input.bytes),
  });

  if (!uploadRes.ok) {
    throw new Error(`Blogger-foto-upload mislukt (${uploadRes.status}).`);
  }

  const json = (await uploadRes.json()) as {
    sessionStatus?: {
      additionalInfo?: {
        "uploader_service.GoogleRupioAdditionalInfo"?: {
          completionInfo?: {
            customerSpecificInfo?: { url?: string };
          };
        };
      };
    };
  };

  const rawUrl =
    json.sessionStatus?.additionalInfo?.["uploader_service.GoogleRupioAdditionalInfo"]
      ?.completionInfo?.customerSpecificInfo?.url;
  if (!rawUrl) {
    throw new Error("Blogger gaf geen permanente foto-URL terug.");
  }

  return toFullResolutionBloggerImageUrl(rawUrl);
}

/** Zet Blogger-upload-URL om naar full-resolution (s0), zoals de editor vaak doet. */
export function toFullResolutionBloggerImageUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const parts = parsed.pathname.split("/").filter(Boolean);
    if (parts.length === 0) return url;
    const file = parts.pop();
    if (!file) return url;
    if (parts.length > 0 && (/^s\d+$/i.test(parts[parts.length - 1]) || /^w\d+/i.test(parts[parts.length - 1]))) {
      parts.pop();
    }
    parts.push("s0", file);
    parsed.pathname = `/${parts.join("/")}`;
    return parsed.toString();
  } catch {
    return url;
  }
}

/** Vervang img-src URLs in HTML (exacter match op src="..."). */
export function rewriteHtmlImageSources(html: string, replacements: Map<string, string>): string {
  if (replacements.size === 0) return html;
  return html.replace(/(<img\b[^>]*\bsrc=["'])([^"']+)(["'][^>]*>)/gi, (full, pre, src, post) => {
    const next = replacements.get(src) ?? replacements.get(decodeURIComponent(src));
    if (!next) return full;
    return `${pre}${next}${post}`;
  });
}

/** Zet VICE-editor-HTML om naar Blogger-vriendelijke content. */
export function toBloggerHtml(bodyHtml: string): string {
  let html = bodyHtml;
  html = html.replace(
    /<div[^>]*data-blog-more[^>]*>[\s\S]*?<\/div>/gi,
    "<!--more-->",
  );
  html = html.replace(
    /<figure[^>]*data-visual-id=["']([^"']+)["'][^>]*>[\s\S]*?<img[^>]*src=["']([^"']+)["'][^>]*alt=["']([^"']*)["'][^>]*>[\s\S]*?<\/figure>/gi,
    (_m, _id, src, alt) => `<p><img src="${src}" alt="${alt}" /></p>`,
  );
  html = html.replace(
    /<figure[^>]*>[\s\S]*?<img[^>]*src=["']([^"']+)["'][^>]*(?:alt=["']([^"']*)["'])?[^>]*>[\s\S]*?<\/figure>/gi,
    (_m, src, alt) => `<p><img src="${src}" alt="${alt ?? ""}" /></p>`,
  );
  html = html.replace(/<button\b[^>]*>[\s\S]*?<\/button>/gi, "");
  html = html.replace(/\scontenteditable=["'][^"']*["']/gi, "");
  html = html.replace(/\sdata-[a-z-]+=["'][^"']*["']/gi, "");
  html = html.replace(/\sclass=["'][^"']*["']/gi, "");
  return html.trim();
}

function parseDefaultPostLocation(meta: Record<string, unknown>): BloggerPostLocation | null {
  const raw = meta.defaultPostLocation;
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const name = String(row.name ?? "").trim();
  if (!name) return null;
  const lat = Number(row.lat);
  const lng = Number(row.lng);
  return {
    name,
    ...(Number.isFinite(lat) ? { lat } : {}),
    ...(Number.isFinite(lng) ? { lng } : {}),
  };
}

export function emptyBloggerStatus(): BloggerPublicStatus {
  return {
    connected: false,
    status: "disconnected",
    accountEmail: "",
    blogId: null,
    blogName: null,
    blogUrl: null,
    defaultPostLocation: null,
    lastError: "",
  };
}

export function parseBloggerPublic(raw: unknown): BloggerPublicStatus {
  if (!raw || typeof raw !== "object") return emptyBloggerStatus();
  const row = raw as Record<string, unknown>;
  const meta =
    row.metadata && typeof row.metadata === "object" ? (row.metadata as Record<string, unknown>) : {};
  const defaultFromRow =
    row.defaultPostLocation && typeof row.defaultPostLocation === "object"
      ? parseDefaultPostLocation({ defaultPostLocation: row.defaultPostLocation })
      : null;
  return {
    connected: Boolean(row.connected),
    status: String(row.status ?? "disconnected"),
    accountEmail: String(row.accountEmail ?? ""),
    blogId: row.blogId ? String(row.blogId) : null,
    blogName: row.blogName ? String(row.blogName) : null,
    blogUrl: row.blogUrl ? String(row.blogUrl) : null,
    defaultPostLocation: defaultFromRow ?? parseDefaultPostLocation(meta),
    lastError: String(row.lastError ?? ""),
    updatedAt: row.updatedAt ? String(row.updatedAt) : undefined,
  };
}

export function parseBloggerSecrets(raw: unknown): BloggerSecrets | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  if (!row.accessToken && !row.refreshToken) return null;
  return {
    accessToken: String(row.accessToken ?? ""),
    refreshToken: String(row.refreshToken ?? ""),
    tokenExpiresAt: row.tokenExpiresAt ? String(row.tokenExpiresAt) : null,
    metadata: row.metadata && typeof row.metadata === "object" ? (row.metadata as Record<string, unknown>) : {},
    accountEmail: String(row.accountEmail ?? ""),
  };
}
