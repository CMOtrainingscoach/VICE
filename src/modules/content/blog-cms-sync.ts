import {
  getBloggerPost,
  toBloggerHtml,
  updateBloggerPost,
  uploadBloggerPhoto,
} from "@/lib/integrations/blogger";
import { resolveBlogPostLocation } from "@/lib/content/blog-location";
import {
  parseWordPressPublic,
  parseWordPressSecrets,
  updateWordPressPost,
  uploadWordPressMedia,
  type WordPressSecrets,
} from "@/lib/integrations/wordpress";
import { hydrateInlineVisualUrls, normalizeBlogDocument } from "@/lib/content/blog-ai";
import type { BlogConcept } from "@/lib/content/blog-types";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { BlogCmsProvider } from "@/lib/content/blog-cms-provider";
import { inferBlogCmsProvider } from "@/lib/content/blog-cms-provider";
import { ensureBloggerAccessTokenForTenant } from "@/modules/integrations/blogger-actions";

export async function buildBlogCmsHtml(concept: BlogConcept): Promise<{ title: string; content: string }> {
  const visualRows = concept.visuals
    .filter((v) => v.storagePath)
    .map((v) => ({
      id: v.id,
      storagePath: v.storagePath,
      mimeType: v.mimeType,
      altText: v.altText,
      url: v.url,
    }));

  const withUrls: { id: string; url: string | null; altText: string }[] = visualRows.map((v) => ({
    id: v.id,
    url: v.url,
    altText: v.altText,
  }));

  const document = normalizeBlogDocument(concept.title, concept.bodyHtml);
  let body = hydrateInlineVisualUrls(document.bodyHtml, withUrls);

  const missingHosted = visualRows.filter((v) => !withUrls.find((row) => row.id === v.id)?.url);
  if (missingHosted.length > 0) {
    // Best-effort: URLs worden pas bij publicatie geüpload; sync gebruikt bestaande hosted URLs in HTML.
  }

  if (
    concept.selectedVisualId &&
    !body.includes(`data-visual-id="${concept.selectedVisualId}"`) &&
    !body.includes(`data-visual-id='${concept.selectedVisualId}'`)
  ) {
    const selected = withUrls.find((item) => item.id === concept.selectedVisualId);
    if (selected?.url) {
      body = `<p><img src="${selected.url}" alt="${selected.altText.replace(/"/g, "&quot;")}" /></p>${body}`;
    }
  }

  return { title: document.title, content: toBloggerHtml(body) };
}

async function buildBlogCmsHtmlWithFreshMedia(
  tenantId: string,
  concept: BlogConcept,
  provider: BlogCmsProvider,
): Promise<{ title: string; content: string }> {
  const admin = createAdminClient();
  const visualRows = concept.visuals.filter((v) => v.storagePath);
  const hosted = new Map<string, string>();

  if (provider === "blogger") {
    const accessToken = await ensureBloggerAccessTokenForTenant(tenantId);
    for (const visual of visualRows) {
      const downloaded = await admin.storage.from("content-assets").download(visual.storagePath);
      if (downloaded.error || !downloaded.data) continue;
      const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
      const ext = visual.mimeType.includes("jpeg") || visual.mimeType.includes("jpg")
        ? "jpg"
        : visual.mimeType.includes("webp")
          ? "webp"
          : "png";
      try {
        const url = await uploadBloggerPhoto({
          accessToken,
          bytes,
          mimeType: visual.mimeType || "image/png",
          fileName: `vice-${visual.id}.${ext}`,
        });
        hosted.set(visual.id, url);
      } catch {
        if (visual.url) hosted.set(visual.id, visual.url);
      }
    }
  } else {
    const secrets = await loadWordPressSecrets(tenantId);
    if (!secrets) throw new Error("WordPress-koppeling ontbreekt.");
    for (const visual of visualRows) {
      const downloaded = await admin.storage.from("content-assets").download(visual.storagePath);
      if (downloaded.error || !downloaded.data) continue;
      const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
      const ext = visual.mimeType.includes("jpeg") || visual.mimeType.includes("jpg")
        ? "jpg"
        : visual.mimeType.includes("webp")
          ? "webp"
          : "png";
      try {
        const url = await uploadWordPressMedia({
          secrets,
          bytes,
          mimeType: visual.mimeType || "image/png",
          fileName: `vice-${visual.id}.${ext}`,
        });
        hosted.set(visual.id, url);
      } catch {
        if (visual.url) hosted.set(visual.id, visual.url);
      }
    }
  }

  const withUrls = visualRows.map((v) => ({
    id: v.id,
    url: hosted.get(v.id) ?? v.url,
    altText: v.altText,
  }));

  const document = normalizeBlogDocument(concept.title, concept.bodyHtml);
  let body = hydrateInlineVisualUrls(document.bodyHtml, withUrls);
  if (
    concept.selectedVisualId &&
    !body.includes(`data-visual-id="${concept.selectedVisualId}"`) &&
    !body.includes(`data-visual-id='${concept.selectedVisualId}'`)
  ) {
    const selected = withUrls.find((item) => item.id === concept.selectedVisualId);
    if (selected?.url) {
      body = `<p><img src="${selected.url}" alt="${selected.altText.replace(/"/g, "&quot;")}" /></p>${body}`;
    }
  }

  return { title: document.title, content: toBloggerHtml(body) };
}

async function loadWordPressSecrets(tenantId: string): Promise<WordPressSecrets | null> {
  const supabase = await createClient();
  const secretsResult = await supabase.schema("app").rpc("get_tenant_integration_secrets", {
    p_tenant_id: tenantId,
    p_provider: "wordpress",
  });
  if (secretsResult.error) return null;
  const status = await supabase.schema("app").rpc("get_tenant_integration_public", {
    p_tenant_id: tenantId,
    p_provider: "wordpress",
  });
  const siteUrl = status.data ? parseWordPressPublic(status.data).siteUrl : null;
  return parseWordPressSecrets(secretsResult.data, siteUrl);
}

async function loadBloggerDefaultLocation(tenantId: string) {
  const supabase = await createClient();
  const secretsResult = await supabase.schema("app").rpc("get_tenant_integration_secrets", {
    p_tenant_id: tenantId,
    p_provider: "blogger",
  });
  if (secretsResult.error || !secretsResult.data) return null;
  const raw = secretsResult.data as Record<string, unknown>;
  const meta = raw.metadata && typeof raw.metadata === "object" ? (raw.metadata as Record<string, unknown>) : {};
  const loc = meta.defaultPostLocation;
  if (!loc || typeof loc !== "object") return null;
  const row = loc as Record<string, unknown>;
  const name = String(row.name ?? "").trim();
  if (!name) return null;
  return resolveBlogPostLocation({ name: "" }, { name, lat: Number(row.lat), lng: Number(row.lng) });
}

export async function pushBlogConceptToCms(
  tenantId: string,
  concept: BlogConcept,
  options?: { refreshMedia?: boolean; preserveCmsState?: boolean },
): Promise<{ url: string }> {
  if (!concept.publishedPostId) {
    throw new Error("Dit artikel heeft nog geen CMS-post om bij te werken. Publiceer het eerst.");
  }

  const supabase = await createClient();
  const wpStatus = await supabase.schema("app").rpc("get_tenant_integration_public", {
    p_tenant_id: tenantId,
    p_provider: "wordpress",
  });
  const wpSiteUrl = wpStatus.data ? parseWordPressPublic(wpStatus.data).siteUrl : null;
  const provider = inferBlogCmsProvider(concept, wpSiteUrl);
  if (!provider) {
    throw new Error("Kon niet bepalen of dit artikel op Blogger of WordPress staat. Publiceer opnieuw vanuit VICE.");
  }

  const { title, content } = options?.refreshMedia
    ? await buildBlogCmsHtmlWithFreshMedia(tenantId, concept, provider)
    : await buildBlogCmsHtml(concept);

  if (provider === "blogger") {
    const bloggerStatus = await supabase.schema("app").rpc("get_tenant_integration_public", {
      p_tenant_id: tenantId,
      p_provider: "blogger",
    });
    const blogId = bloggerStatus.data
      ? String((bloggerStatus.data as Record<string, unknown>).blogId ?? "")
      : "";
    if (!blogId) throw new Error("Kies een Blogger-blog in Instellingen.");
    const accessToken = await ensureBloggerAccessTokenForTenant(tenantId);
    const tenantDefault = await loadBloggerDefaultLocation(tenantId);
    const location = resolveBlogPostLocation(concept.postLocation, tenantDefault);
    let preservePublished: string | null = null;
    if (options?.preserveCmsState) {
      const snapshot = await getBloggerPost({
        accessToken,
        blogId,
        postId: concept.publishedPostId,
      });
      if (
        concept.cmsPublishStatus === "scheduled" ||
        snapshot.status.toUpperCase() === "SCHEDULED"
      ) {
        preservePublished = snapshot.published;
      }
    }
    const updated = await updateBloggerPost({
      accessToken,
      blogId,
      postId: concept.publishedPostId,
      title,
      content,
      location,
      preservePublished,
    });
    return { url: updated.url || concept.publishedUrl || "" };
  }

  const secrets = await loadWordPressSecrets(tenantId);
  if (!secrets) throw new Error("WordPress-koppeling ontbreekt.");
  const updated = await updateWordPressPost({
    secrets,
    postId: concept.publishedPostId,
    title,
    content,
  });
  return { url: updated.url || concept.publishedUrl || "" };
}