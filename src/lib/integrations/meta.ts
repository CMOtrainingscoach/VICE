import {
  META_CONNECT_PATH,
  META_CALLBACK_PATH,
  META_OAUTH_COOKIE,
  META_REDIRECT_COOKIE,
  buildMetaAuthUrl,
  metaRedirectUri,
} from "@/lib/integrations/meta-oauth";

/**
 * Minimal OAuth scopes for first connect. Each permission must exist under
 * Meta → Use cases → Facebook Login before the login dialog will succeed.
 */
export const META_OAUTH_SCOPES_MINIMAL = [
  "public_profile",
  "email",
  "pages_show_list",
  "pages_read_engagement",
  "business_management",
] as const;

/** Extra scopes for publish/insights (add in Meta use case + App Review, then set META_OAUTH_SCOPE_MODE=extended). */
export const META_OAUTH_SCOPES_EXTENDED = [
  "pages_manage_posts",
  "read_insights",
  "instagram_basic",
  "instagram_content_publish",
  "instagram_manage_insights",
] as const;

export function metaOAuthScopesForConnect(): string[] {
  const override = process.env.META_OAUTH_SCOPES?.trim();
  if (override) {
    return override
      .split(/[,\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  const mode = process.env.META_OAUTH_SCOPE_MODE?.trim().toLowerCase();
  if (mode === "extended" || mode === "full") {
    return [...META_OAUTH_SCOPES_MINIMAL, ...META_OAUTH_SCOPES_EXTENDED];
  }
  return [...META_OAUTH_SCOPES_MINIMAL];
}

export type MetaPublicStatus = {
  connected: boolean;
  status: string;
  accountEmail: string;
  facebookPageId: string | null;
  facebookPageName: string | null;
  facebookPageUrl: string | null;
  instagramAccountId: string | null;
  instagramUsername: string | null;
  lastError: string;
  updatedAt?: string;
};

export type MetaFacebookPage = {
  id: string;
  name: string;
  link: string | null;
  accessToken: string;
  instagramAccountId: string | null;
  instagramUsername: string | null;
};

export function emptyMetaStatus(): MetaPublicStatus {
  return {
    connected: false,
    status: "disconnected",
    accountEmail: "",
    facebookPageId: null,
    facebookPageName: null,
    facebookPageUrl: null,
    instagramAccountId: null,
    instagramUsername: null,
    lastError: "",
  };
}

export function parseMetaPublic(raw: unknown): MetaPublicStatus {
  if (!raw || typeof raw !== "object") return emptyMetaStatus();
  const row = raw as Record<string, unknown>;
  return {
    connected: Boolean(row.connected),
    status: String(row.status ?? "disconnected"),
    accountEmail: String(row.accountEmail ?? ""),
    facebookPageId: row.facebookPageId ? String(row.facebookPageId) : null,
    facebookPageName: row.facebookPageName ? String(row.facebookPageName) : null,
    facebookPageUrl: row.facebookPageUrl ? String(row.facebookPageUrl) : null,
    instagramAccountId: row.instagramAccountId ? String(row.instagramAccountId) : null,
    instagramUsername: row.instagramUsername ? String(row.instagramUsername) : null,
    lastError: String(row.lastError ?? ""),
    updatedAt: row.updatedAt ? String(row.updatedAt) : undefined,
  };
}

export function buildMetaAuthUrlForTenant(state: string, redirectUri?: string) {
  return buildMetaAuthUrl(state, redirectUri ?? metaRedirectUri(), metaOAuthScopesForConnect());
}

export {
  META_CONNECT_PATH,
  META_CALLBACK_PATH,
  META_OAUTH_COOKIE,
  META_REDIRECT_COOKIE,
  metaRedirectUri,
};
