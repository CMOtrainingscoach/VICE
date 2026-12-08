"use server";

import { revalidatePath } from "next/cache";
import {
  listBloggerBlogs,
  parseBloggerPublic,
  parseBloggerSecrets,
  getBloggerPost,
  publishBloggerPost,
  publishOrScheduleBloggerPost,
  refreshBloggerAccessToken,
  toBloggerHtml,
  updateBloggerPost,
  uploadBloggerPhoto,
  type BloggerPostLocation,
  type BloggerBlog,
  type BloggerPublicStatus,
} from "@/lib/integrations/blogger";
import { hydrateInlineVisualUrls, normalizeBlogDocument } from "@/lib/content/blog-ai";
import {
  parseBlogCmsPublishStatus,
  parseBlogPostLocation,
  resolveBlogPostLocation,
} from "@/lib/content/blog-location";
import {
  captureBlogContentLearningOnPublish,
  loadBlogConceptAction,
} from "@/modules/content/blog-actions";
import { requirePlatformAdminMfa, requireSession } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };

const MISSING = /get_tenant_integration|upsert_tenant_integration|disconnect_tenant_integration|schema cache|does not exist|Could not find the function/i;

function migration(message: string) {
  return MISSING.test(message)
    ? "Pas migratie 20260330135100_tenant_integrations.sql toe in de Supabase SQL-editor."
    : message;
}

async function authed() {
  const session = await requireSession();
  await requirePlatformAdminMfa(session);
  return createClient();
}

export async function getBloggerStatusAction(tenantId: string): Promise<ActionResult<BloggerPublicStatus>> {
  const supabase = await authed();
  const result = await supabase.schema("app").rpc("get_tenant_integration_public", {
    p_tenant_id: tenantId,
    p_provider: "blogger",
  });
  if (result.error) return { ok: false, error: migration(result.error.message) };
  const status = parseBloggerPublic(result.data);
  if (!status.defaultPostLocation) {
    const secretsResult = await supabase.schema("app").rpc("get_tenant_integration_secrets", {
      p_tenant_id: tenantId,
      p_provider: "blogger",
    });
    if (!secretsResult.error && secretsResult.data) {
      const secrets = parseBloggerSecrets(secretsResult.data);
      const meta = secrets?.metadata ?? {};
      const loc = meta.defaultPostLocation;
      if (loc && typeof loc === "object") {
        const row = loc as Record<string, unknown>;
        const name = String(row.name ?? "").trim();
        if (name) {
          status.defaultPostLocation = {
            name,
            ...(Number.isFinite(Number(row.lat)) ? { lat: Number(row.lat) } : {}),
            ...(Number.isFinite(Number(row.lng)) ? { lng: Number(row.lng) } : {}),
          };
        }
      }
    }
  }
  return { ok: true, data: status };
}

export async function saveBloggerDefaultLocationAction(
  tenantId: string,
  location: BloggerPostLocation,
): Promise<ActionResult<BloggerPublicStatus>> {
  const name = location.name?.trim();
  if (!name) return { ok: false, error: "Vul een locatienaam in (bv. stad of bedrijfsadres)." };
  const supabase = await authed();
  const updated = await supabase.schema("app").rpc("update_tenant_integration_metadata", {
    p_tenant_id: tenantId,
    p_provider: "blogger",
    p_metadata: {
      defaultPostLocation: {
        name,
        ...(typeof location.lat === "number" ? { lat: location.lat } : {}),
        ...(typeof location.lng === "number" ? { lng: location.lng } : {}),
      },
    },
  });
  if (updated.error) return { ok: false, error: migration(updated.error.message) };
  revalidatePath(`/klanten/${tenantId}`);
  return getBloggerStatusAction(tenantId);
}

export async function listTenantBloggerBlogsAction(tenantId: string): Promise<ActionResult<BloggerBlog[]>> {
  try {
    const accessToken = await ensureBloggerAccessTokenForTenant(tenantId);
    const blogs = await listBloggerBlogs(accessToken);
    return { ok: true, data: blogs };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Blogs ophalen mislukt" };
  }
}

export async function selectBloggerBlogAction(
  tenantId: string,
  blog: BloggerBlog,
): Promise<ActionResult<BloggerPublicStatus>> {
  const supabase = await authed();
  const updated = await supabase.schema("app").rpc("update_tenant_integration_metadata", {
    p_tenant_id: tenantId,
    p_provider: "blogger",
    p_metadata: {
      blogId: blog.id,
      blogName: blog.name,
      blogUrl: blog.url,
    },
  });
  if (updated.error) return { ok: false, error: migration(updated.error.message) };
  revalidatePath(`/klanten/${tenantId}`);
  return { ok: true, data: parseBloggerPublic(updated.data) };
}

export async function disconnectBloggerAction(tenantId: string): Promise<ActionResult> {
  const supabase = await authed();
  const result = await supabase.schema("app").rpc("disconnect_tenant_integration", {
    p_tenant_id: tenantId,
    p_provider: "blogger",
  });
  if (result.error) return { ok: false, error: migration(result.error.message) };
  revalidatePath(`/klanten/${tenantId}`);
  return { ok: true };
}

export async function publishBlogConceptToBloggerAction(
  conceptId: string,
  options?: {
    asDraft?: boolean;
    /** ISO- of datetime-local string */
    scheduleAt?: string;
    location?: BloggerPostLocation | null;
  },
): Promise<ActionResult<{ url: string; postId: string }>> {
  const supabase = await authed();
  const loaded = await supabase.schema("app").rpc("get_blog_concept", { p_concept_id: conceptId });
  if (loaded.error || !loaded.data) {
    return { ok: false, error: loaded.error?.message ?? "Concept niet gevonden" };
  }

  const row = loaded.data as Record<string, unknown>;
  const tenantId = String(row.tenantId ?? "");
  if (!tenantId) return { ok: false, error: "Concept mist klant" };

  const statusResult = await supabase.schema("app").rpc("get_tenant_integration_public", {
    p_tenant_id: tenantId,
    p_provider: "blogger",
  });
  if (statusResult.error) return { ok: false, error: migration(statusResult.error.message) };
  const status = parseBloggerPublic(statusResult.data);
  if (!status.connected || !status.blogId) {
    return {
      ok: false,
      error: "Koppel eerst Google Blogger en kies een blog bij Instellingen van deze klant.",
    };
  }

  const title = String(row.title ?? "").trim();
  const rawBody = String(row.bodyHtml ?? "");
  if (!title || !rawBody.trim()) {
    return { ok: false, error: "Het concept heeft nog geen titel of tekst om te publiceren." };
  }

  const visuals = Array.isArray(row.visuals) ? row.visuals : [];
  const visualRows = visuals
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    .filter((item) => item.id && item.storagePath)
    .map((item) => ({
      id: String(item.id),
      storagePath: String(item.storagePath),
      mimeType: String(item.mimeType ?? "image/png"),
      altText: String(item.altText ?? ""),
    }));

  try {
    const bloggerStatus = await getBloggerStatusAction(tenantId);
    const tenantDefault = bloggerStatus.ok ? bloggerStatus.data?.defaultPostLocation ?? null : null;
    const conceptLocation = parseBlogPostLocation(row.postLocation);
    const location = resolveBlogPostLocation(conceptLocation, tenantDefault, options?.location ?? null);

    if (options?.location || options?.scheduleAt) {
      await supabase.schema("app").rpc("save_blog_concept", {
        p_concept_id: conceptId,
        p_expected: null,
        p_patch: {
          postLocation: location ? { name: location.name, lat: location.lat, lng: location.lng } : conceptLocation,
          ...(options.scheduleAt
            ? { scheduledPublishAt: new Date(options.scheduleAt).toISOString() }
            : {}),
        },
      });
    }

    const accessToken = await ensureBloggerAccessTokenForTenant(tenantId);
    const admin = createAdminClient();

    // Upload elke visual naar Blogger-foto-opslag (zelfde plek als handmatige upload in de editor).
    const bloggerUrls = new Map<string, string>();
    for (const visual of visualRows) {
      const downloaded = await admin.storage.from("content-assets").download(visual.storagePath);
      if (downloaded.error || !downloaded.data) {
        throw new Error(`Visual kon niet worden gelezen: ${visual.id}`);
      }
      const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
      const ext = visual.mimeType.includes("jpeg") || visual.mimeType.includes("jpg")
        ? "jpg"
        : visual.mimeType.includes("webp")
          ? "webp"
          : "png";
      const hosted = await uploadBloggerPhoto({
        accessToken,
        bytes,
        mimeType: visual.mimeType || "image/png",
        fileName: `vice-${visual.id}.${ext}`,
      });
      bloggerUrls.set(visual.id, hosted);
    }

    const withUrls = visualRows.map((visual) => ({
      id: visual.id,
      url: bloggerUrls.get(visual.id) ?? null,
      altText: visual.altText,
    }));

    const document = normalizeBlogDocument(title, rawBody);
    let body = hydrateInlineVisualUrls(document.bodyHtml, withUrls);

    const selectedId = row.selectedVisualId ? String(row.selectedVisualId) : null;
    if (
      selectedId &&
      !body.includes(`data-visual-id="${selectedId}"`) &&
      !body.includes(`data-visual-id='${selectedId}'`)
    ) {
      const selected = withUrls.find((item) => item.id === selectedId);
      if (selected?.url) {
        body = `<p><img src="${selected.url}" alt="${selected.altText.replace(/"/g, "&quot;")}" /></p>${body}`;
      }
    }

    const content = toBloggerHtml(body);

    const existingPostId = row.publishedPostId ? String(row.publishedPostId) : "";
    let postId = existingPostId;
    let url = String(row.publishedUrl ?? "");

    if (existingPostId) {
      const snapshot = await getBloggerPost({
        accessToken,
        blogId: status.blogId,
        postId: existingPostId,
      });
      const scheduleMs = options?.scheduleAt ? Date.parse(options.scheduleAt) : null;
      const preservePublished =
        parseBlogCmsPublishStatus(row.cmsPublishStatus) === "scheduled" ||
        snapshot.status.toUpperCase() === "SCHEDULED"
          ? snapshot.published
          : scheduleMs && scheduleMs > Date.now()
            ? new Date(scheduleMs).toISOString()
            : null;
      const updated = await updateBloggerPost({
        accessToken,
        blogId: status.blogId,
        postId: existingPostId,
        title: document.title,
        content,
        location,
        preservePublished,
      });
      postId = updated.postId;
      url = updated.url;
    } else {
      const created = await publishBloggerPost({
        accessToken,
        blogId: status.blogId,
        title: document.title,
        content,
        isDraft: true,
        location,
      });
      postId = created.postId;
      url = created.url;
    }

    const scheduleMs = options?.scheduleAt ? Date.parse(options.scheduleAt) : null;
    const wantSchedule = scheduleMs != null && scheduleMs > Date.now() + 30_000;
    let cmsStatus: "draft" | "scheduled" | "live" = "draft";
    let scheduledAt: string | null = wantSchedule ? new Date(scheduleMs).toISOString() : null;

    if (wantSchedule) {
      const scheduled = await publishOrScheduleBloggerPost({
        accessToken,
        blogId: status.blogId,
        postId,
        publishDate: scheduledAt,
      });
      url = scheduled.url;
      cmsStatus = "scheduled";
    } else if (!(options?.asDraft ?? false)) {
      const live = await publishOrScheduleBloggerPost({
        accessToken,
        blogId: status.blogId,
        postId,
      });
      url = live.url;
      cmsStatus = "live";
      scheduledAt = null;
    }

    const marked = await supabase.schema("app").rpc("mark_blog_concept_published", {
      p_concept_id: conceptId,
      p_url: url,
      p_post_id: postId,
      p_is_live: cmsStatus === "live",
      p_provider: "blogger",
      p_cms_status: cmsStatus,
      p_scheduled_at: scheduledAt,
    });
    if (marked.error) {
      return { ok: false, error: migration(marked.error.message) };
    }

    const loadedConcept = await loadBlogConceptAction(conceptId);
    if (loadedConcept.ok && loadedConcept.data) {
      await captureBlogContentLearningOnPublish(supabase, loadedConcept.data);
    }

    return { ok: true, data: { url, postId } };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Publiceren mislukt" };
  }
}

export async function ensureBloggerAccessTokenForTenant(tenantId: string): Promise<string> {
  const supabase = await authed();
  const secretsResult = await supabase.schema("app").rpc("get_tenant_integration_secrets", {
    p_tenant_id: tenantId,
    p_provider: "blogger",
  });
  if (secretsResult.error) throw new Error(migration(secretsResult.error.message));
  const secrets = parseBloggerSecrets(secretsResult.data);
  if (!secrets?.refreshToken && !secrets?.accessToken) {
    throw new Error("Geen Blogger-koppeling gevonden");
  }

  const expiresAt = secrets.tokenExpiresAt ? new Date(secrets.tokenExpiresAt).getTime() : 0;
  const stillValid = secrets.accessToken && expiresAt > Date.now() + 60_000;
  if (stillValid) return secrets.accessToken;

  if (!secrets.refreshToken) {
    throw new Error("Blogger-sessie verlopen. Koppel Google Blogger opnieuw.");
  }

  const refreshed = await refreshBloggerAccessToken(secrets.refreshToken);
  const expires = new Date(Date.now() + refreshed.expiresIn * 1000).toISOString();
  const upsert = await supabase.schema("app").rpc("upsert_tenant_integration_tokens", {
    p_tenant_id: tenantId,
    p_provider: "blogger",
    p_account_email: secrets.accountEmail,
    p_access_token: refreshed.accessToken,
    p_refresh_token: secrets.refreshToken,
    p_token_expires_at: expires,
    p_metadata: {},
  });
  if (upsert.error) throw new Error(migration(upsert.error.message));
  return refreshed.accessToken;
}
