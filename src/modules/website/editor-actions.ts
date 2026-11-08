"use server";

import { revalidatePath } from "next/cache";
import {
  WEBSITE_EDITOR_BUCKET,
  WEBSITE_EDITOR_MIGRATION,
  type WebsiteEditorSettings,
  type WebsiteLayout,
  type WebsiteLayoutSummary,
} from "@/lib/website/editor-types";
import { parseBloggerThemeXml } from "@/lib/website/blogger-theme-parse";
import { bloggerThemeToLayout } from "@/lib/website/blogger-theme-to-layout";
import {
  layoutDocumentSchema,
  parseLayoutDocument,
  type LayoutDocument,
} from "@/lib/website/editor-schema";
import { proposeWebsiteLayoutFromContext } from "@/lib/website/editor-ai";
import { exportElementorJson } from "@/lib/website/export-elementor";
import { exportAvadaPayload } from "@/lib/website/export-avada";
import { renderLayoutBodyFragment } from "@/lib/website/layout-renderer";
import {
  parseBloggerPublic,
  parseBloggerSecrets,
  publishBloggerPost,
  refreshBloggerAccessToken,
  toBloggerHtml,
} from "@/lib/integrations/blogger";
import {
  parseWordPressPublic,
  parseWordPressSecrets,
  publishWordPressPage,
} from "@/lib/integrations/wordpress";
import { loadClientBrandAction } from "@/modules/brand/actions";
import { loadStrategyDocumentAction } from "@/modules/strategy/actions";
import { requirePlatformAdminMfa, requireSession } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { ClientBrand } from "@/lib/brand/types";

export type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };

const MISSING =
  /website_editor|website_layout|get_website_editor|save_website_layout|schema cache|does not exist|Could not find the function/i;

function migrationMsg(message: string) {
  return MISSING.test(message) ? WEBSITE_EDITOR_MIGRATION : message;
}

async function authed() {
  const session = await requireSession();
  await requirePlatformAdminMfa(session);
  return createClient();
}

function revalidate(tenantId: string) {
  revalidatePath(`/klanten/${tenantId}/strategie/website`);
}

function parseSettings(raw: unknown): WebsiteEditorSettings {
  const row = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const cms = row.cms === "blogger" || row.cms === "wordpress" ? row.cms : null;
  const wpBuilder = row.wpBuilder === "avada" || row.wpBuilder === "elementor" ? row.wpBuilder : null;
  return {
    cms,
    wpBuilder,
    bloggerThemePath: String(row.bloggerThemePath ?? ""),
    bloggerThemeName: String(row.bloggerThemeName ?? ""),
    themeSummary:
      row.themeSummary && typeof row.themeSummary === "object"
        ? (row.themeSummary as Record<string, unknown>)
        : {},
    updatedAt: row.updatedAt ? String(row.updatedAt) : null,
  };
}

function parseLayoutSummary(row: Record<string, unknown>): WebsiteLayoutSummary {
  return {
    id: String(row.id ?? ""),
    name: String(row.name ?? ""),
    slug: String(row.slug ?? ""),
    status: row.status === "published" ? "published" : "draft",
    cms: row.cms === "blogger" || row.cms === "wordpress" ? row.cms : null,
    wpBuilder: row.wpBuilder === "avada" || row.wpBuilder === "elementor" ? row.wpBuilder : null,
    remoteRef: String(row.remoteRef ?? ""),
    publishedAt: row.publishedAt ? String(row.publishedAt) : null,
    updatedAt: String(row.updatedAt ?? ""),
    aiProposalAt: row.aiProposalAt ? String(row.aiProposalAt) : null,
  };
}

function parseLayout(raw: unknown): WebsiteLayout | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const summary = parseLayoutSummary(row);
  return {
    ...summary,
    document: parseLayoutDocument(row.document),
  };
}

export async function loadWebsiteEditorSettingsAction(
  tenantId: string,
): Promise<ActionResult<WebsiteEditorSettings>> {
  try {
    const supabase = await authed();
    const res = await supabase.schema("app").rpc("get_website_editor_settings", { p_tenant_id: tenantId });
    if (res.error) return { ok: false, error: migrationMsg(res.error.message) };
    return { ok: true, data: parseSettings(res.data) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Laden mislukt" };
  }
}

export async function saveWebsiteEditorCmsAction(
  tenantId: string,
  input: { cms: string; wpBuilder: string },
): Promise<ActionResult<WebsiteEditorSettings>> {
  try {
    const supabase = await authed();
    const res = await supabase.schema("app").rpc("save_website_editor_settings", {
      p_tenant_id: tenantId,
      p_cms: input.cms,
      p_wp_builder: input.wpBuilder,
      p_blogger_theme_path: null,
      p_blogger_theme_name: null,
      p_theme_summary: null,
    });
    if (res.error) return { ok: false, error: migrationMsg(res.error.message) };
    revalidate(tenantId);
    return { ok: true, data: parseSettings(res.data) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Opslaan mislukt" };
  }
}

export type BloggerThemeUploadResult = {
  settings: WebsiteEditorSettings;
  layout: WebsiteLayout;
  importMessage: string;
};

async function resolveHomepageLayoutId(supabase: Awaited<ReturnType<typeof authed>>, tenantId: string) {
  const res = await supabase.schema("app").rpc("list_website_layouts", { p_tenant_id: tenantId });
  if (res.error || !Array.isArray(res.data)) return null;
  const home = res.data.find((row) => String((row as { slug?: string }).slug ?? "") === "homepage");
  return home ? String((home as { id: string }).id) : null;
}

async function saveThemeImportLayout(
  tenantId: string,
  document: LayoutDocument,
): Promise<ActionResult<WebsiteLayout>> {
  const parsed = layoutDocumentSchema.safeParse(document);
  if (!parsed.success) return { ok: false, error: "Theme kon niet als layout worden opgeslagen." };
  const supabase = await authed();
  const layoutId = await resolveHomepageLayoutId(supabase, tenantId);
  const res = await supabase.schema("app").rpc("save_website_layout", {
    p_tenant_id: tenantId,
    p_layout_id: layoutId,
    p_name: "Homepage (Blogger theme)",
    p_slug: "homepage",
    p_document: parsed.data,
    p_cms: "blogger",
    p_wp_builder: "",
    p_mark_ai: false,
  });
  if (res.error) return { ok: false, error: migrationMsg(res.error.message) };
  const layout = parseLayout(res.data);
  if (!layout) return { ok: false, error: "Layout opslaan mislukt" };
  return { ok: true, data: layout };
}

async function importBloggerThemeXmlToEditor(
  tenantId: string,
  xml: string,
  themeFileName: string,
  storagePath: string,
): Promise<ActionResult<BloggerThemeUploadResult>> {
  const baseSummary = parseBloggerThemeXml(xml);
  const { document, meta } = bloggerThemeToLayout(xml);
  const summary = {
    ...baseSummary,
    importSectionCount: meta.sectionCount,
    importWidgetCount: meta.widgetCount,
    importWarnings: meta.parseWarnings,
    importedAt: new Date().toISOString(),
  };

  const supabase = await authed();
  const res = await supabase.schema("app").rpc("save_website_editor_settings", {
    p_tenant_id: tenantId,
    p_cms: "blogger",
    p_wp_builder: "",
    p_blogger_theme_path: storagePath,
    p_blogger_theme_name: themeFileName,
    p_theme_summary: summary,
  });
  if (res.error) return { ok: false, error: migrationMsg(res.error.message) };

  const savedLayout = await saveThemeImportLayout(tenantId, document);
  if (!savedLayout.ok) return { ok: false, error: savedLayout.error };
  if (!savedLayout.data) return { ok: false, error: "Editor-layout niet opgeslagen" };

  const importMessage =
    meta.sectionCount > 0
      ? `${meta.sectionCount} secties en ${meta.widgetCount} widgets uit het theme staan in de editor.`
      : "Theme opgeslagen; geen Blogger-secties herkend in het XML-bestand.";

  revalidate(tenantId);
  return {
    ok: true,
    data: {
      settings: parseSettings(res.data),
      layout: savedLayout.data,
      importMessage,
    },
  };
}

export async function uploadBloggerThemeAction(
  tenantId: string,
  formData: FormData,
): Promise<ActionResult<BloggerThemeUploadResult>> {
  const file = formData.get("file");
  if (!(file instanceof File)) return { ok: false, error: "Kies een Blogger-theme (.xml)." };
  if (file.size <= 0 || file.size > 5 * 1024 * 1024) {
    return { ok: false, error: "Theme tot 5 MB." };
  }
  const name = file.name.toLowerCase();
  if (!name.endsWith(".xml")) return { ok: false, error: "Alleen .xml Blogger-exports." };
  const text = await file.text();
  const path = `${tenantId}/blogger-theme.xml`;
  const admin = createAdminClient();
  const uploaded = await admin.storage.from(WEBSITE_EDITOR_BUCKET).upload(path, new TextEncoder().encode(text), {
    contentType: "text/xml",
    upsert: true,
  });
  if (uploaded.error) return { ok: false, error: uploaded.error.message };

  return importBloggerThemeXmlToEditor(tenantId, text, file.name, path);
}

export async function reimportBloggerThemeLayoutAction(
  tenantId: string,
): Promise<ActionResult<BloggerThemeUploadResult>> {
  const settings = await loadWebsiteEditorSettingsAction(tenantId);
  if (!settings.ok || !settings.data?.bloggerThemePath) {
    return { ok: false, error: "Geen Blogger-theme geüpload." };
  }
  const admin = createAdminClient();
  const obj = await admin.storage.from(WEBSITE_EDITOR_BUCKET).download(settings.data.bloggerThemePath);
  if (obj.error || !obj.data) {
    return { ok: false, error: obj.error?.message ?? "Themebestand niet gevonden." };
  }
  const text = await obj.data.text();
  return importBloggerThemeXmlToEditor(
    tenantId,
    text,
    settings.data.bloggerThemeName || "blogger-theme.xml",
    settings.data.bloggerThemePath,
  );
}

export async function listWebsiteLayoutsAction(
  tenantId: string,
): Promise<ActionResult<WebsiteLayoutSummary[]>> {
  try {
    const supabase = await authed();
    const res = await supabase.schema("app").rpc("list_website_layouts", { p_tenant_id: tenantId });
    if (res.error) return { ok: false, error: migrationMsg(res.error.message) };
    const list = Array.isArray(res.data) ? res.data : [];
    return {
      ok: true,
      data: list.map((item) => parseLayoutSummary(item as Record<string, unknown>)),
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Laden mislukt" };
  }
}

export async function loadWebsiteLayoutAction(
  tenantId: string,
  layoutId: string,
): Promise<ActionResult<WebsiteLayout>> {
  try {
    const supabase = await authed();
    const res = await supabase.schema("app").rpc("get_website_layout", {
      p_tenant_id: tenantId,
      p_layout_id: layoutId,
    });
    if (res.error) return { ok: false, error: migrationMsg(res.error.message) };
    const layout = parseLayout(res.data);
    if (!layout) return { ok: false, error: "Layout niet gevonden" };
    return { ok: true, data: layout };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Laden mislukt" };
  }
}

export async function saveWebsiteLayoutAction(
  tenantId: string,
  input: {
    layoutId: string | null;
    name: string;
    slug: string;
    document: LayoutDocument;
    cms: string | null;
    wpBuilder: string | null;
  },
): Promise<ActionResult<WebsiteLayout>> {
  const parsed = layoutDocumentSchema.safeParse(input.document);
  if (!parsed.success) return { ok: false, error: "Ongeldig layout-document." };
  try {
    const supabase = await authed();
    const res = await supabase.schema("app").rpc("save_website_layout", {
      p_tenant_id: tenantId,
      p_layout_id: input.layoutId,
      p_name: input.name,
      p_slug: input.slug,
      p_document: parsed.data,
      p_cms: input.cms ?? "",
      p_wp_builder: input.wpBuilder ?? "",
      p_mark_ai: false,
    });
    if (res.error) return { ok: false, error: migrationMsg(res.error.message) };
    const layout = parseLayout(res.data);
    if (!layout) return { ok: false, error: "Opslaan mislukt" };
    revalidate(tenantId);
    return { ok: true, data: layout };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Opslaan mislukt" };
  }
}

export async function proposeWebsiteLayoutAction(
  tenantId: string,
  input: { layoutId: string | null; name: string; slug: string },
): Promise<ActionResult<WebsiteLayout>> {
  try {
    const supabase = await authed();
    const settingsRes = await supabase.schema("app").rpc("get_website_editor_settings", {
      p_tenant_id: tenantId,
    });
    if (settingsRes.error) return { ok: false, error: migrationMsg(settingsRes.error.message) };
    const settings = parseSettings(settingsRes.data);
    if (!settings.cms) return { ok: false, error: "Kies eerst een CMS in de setup." };

    const brand = await loadClientBrandAction(tenantId);
    const strategy = await loadStrategyDocumentAction(tenantId);
    const pagesRes = await supabase.schema("app").rpc("list_website_crawl_pages", {
      p_tenant_id: tenantId,
      p_search: "",
      p_page_type: "",
      p_language: "",
      p_crawl_state: "",
      p_include_archived: false,
    });
    const pages = Array.isArray(pagesRes.data) ? pagesRes.data : [];
    const memoryPages = pages
      .filter((p) => (p as { inMemory?: boolean }).inMemory)
      .map((p) => ({
        title: String((p as { title?: string }).title ?? ""),
        urlPath: String((p as { urlPath?: string }).urlPath ?? ""),
      }));

    const document = await proposeWebsiteLayoutFromContext({
      brand: brand.ok && brand.data?.brand ? brand.data.brand : null,
      auditMarkdown: strategy.ok && strategy.data?.markdown ? strategy.data.markdown : "",
      crawlPages: memoryPages,
      themeSummary: settings.themeSummary,
      layoutName: input.name,
      cms: settings.cms,
    });

    const save = await supabase.schema("app").rpc("save_website_layout", {
      p_tenant_id: tenantId,
      p_layout_id: input.layoutId,
      p_name: input.name,
      p_slug: input.slug,
      p_document: document,
      p_cms: settings.cms,
      p_wp_builder: settings.wpBuilder ?? "",
      p_mark_ai: true,
    });
    if (save.error) return { ok: false, error: migrationMsg(save.error.message) };
    const layout = parseLayout(save.data);
    if (!layout) return { ok: false, error: "Opslaan mislukt" };
    revalidate(tenantId);
    return { ok: true, data: layout };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "AI-voorstel mislukt" };
  }
}

export async function exportWebsiteLayoutJsonAction(
  tenantId: string,
  layoutId: string,
): Promise<ActionResult<{ fileName: string; content: string; format: string }>> {
  const loaded = await loadWebsiteLayoutAction(tenantId, layoutId);
  if (!loaded.ok || !loaded.data) return loaded as ActionResult<{ fileName: string; content: string; format: string }>;
  const doc = parseLayoutDocument(loaded.data.document);
  let builder = loaded.data.wpBuilder;
  if (!builder) {
    const settings = await loadWebsiteEditorSettingsAction(tenantId);
    if (settings.ok && settings.data?.wpBuilder) builder = settings.data.wpBuilder;
  }
  if (builder === "avada") {
    const brand = await loadClientBrandAction(tenantId);
    const brandObj = brand.ok && brand.data?.brand ? brand.data.brand : null;
    return {
      ok: true,
      data: {
        fileName: `${loaded.data.slug}-avada.json`,
        content: exportAvadaPayload(doc, brandObj),
        format: "avada",
      },
    };
  }
  return {
    ok: true,
    data: {
      fileName: `${loaded.data.slug}-elementor.json`,
      content: exportElementorJson(doc),
      format: "elementor",
    },
  };
}

async function ensureBloggerAccessToken(tenantId: string): Promise<string> {
  const supabase = await authed();
  const secretsResult = await supabase.schema("app").rpc("get_tenant_integration_secrets", {
    p_tenant_id: tenantId,
    p_provider: "blogger",
  });
  if (secretsResult.error) throw new Error(secretsResult.error.message);
  const secrets = parseBloggerSecrets(secretsResult.data);
  if (!secrets?.refreshToken && !secrets?.accessToken) throw new Error("Blogger niet gekoppeld.");
  const expiresAt = secrets.tokenExpiresAt ? new Date(secrets.tokenExpiresAt).getTime() : 0;
  if (secrets.accessToken && expiresAt > Date.now() + 60_000) return secrets.accessToken;
  if (!secrets.refreshToken) throw new Error("Blogger-sessie verlopen.");
  const refreshed = await refreshBloggerAccessToken(secrets.refreshToken);
  return refreshed.accessToken;
}

async function bloggerPublishContext(tenantId: string) {
  const supabase = await authed();
  const pub = await supabase.schema("app").rpc("get_tenant_integration_public", {
    p_tenant_id: tenantId,
    p_provider: "blogger",
  });
  const meta = parseBloggerPublic(pub.data);
  if (!meta.blogId) throw new Error("Kies een Blogger-blog in Instellingen.");
  const accessToken = await ensureBloggerAccessToken(tenantId);
  return { accessToken, blogId: meta.blogId };
}

async function wordpressSecrets(tenantId: string) {
  const supabase = await authed();
  const row = await supabase.schema("app").rpc("get_tenant_integration_secrets", {
    p_tenant_id: tenantId,
    p_provider: "wordpress",
  });
  if (row.error || !row.data) throw new Error("WordPress is niet gekoppeld.");
  const secrets = parseWordPressSecrets(row.data);
  if (!secrets) throw new Error("WordPress-gegevens onvolledig.");
  return secrets;
}

export async function publishWebsiteLayoutAction(
  tenantId: string,
  layoutId: string,
  options?: { asDraft?: boolean },
): Promise<ActionResult<{ url: string; remoteRef: string }>> {
  try {
    const loaded = await loadWebsiteLayoutAction(tenantId, layoutId);
    if (!loaded.ok) return { ok: false, error: loaded.error };
    if (!loaded.data) return { ok: false, error: "Layout niet gevonden" };
    const layout = loaded.data;
    const cms = layout.cms;
    if (!cms) return { ok: false, error: "CMS ontbreekt op deze layout." };

    const brand = await loadClientBrandAction(tenantId);
    const brandObj = brand.ok && brand.data?.brand ? brand.data.brand : null;
    const doc = parseLayoutDocument(layout.document);
    const html = renderLayoutBodyFragment(doc, brandObj);
    const status = options?.asDraft ? "draft" : "publish";

    let url = "";
    let remoteRef = "";

    if (cms === "wordpress") {
      const secrets = await wordpressSecrets(tenantId);
      const elementorData =
        layout.wpBuilder === "elementor" ? exportElementorJson(doc) : undefined;
      const published = await publishWordPressPage({
        secrets,
        title: layout.name,
        content: html,
        status,
        elementorData: elementorData,
      });
      url = published.url;
      remoteRef = published.postId;
    } else {
      const { accessToken, blogId } = await bloggerPublishContext(tenantId);
      const content = toBloggerHtml(html);
      const published = await publishBloggerPost({
        accessToken,
        blogId,
        title: layout.name,
        content,
        isDraft: status === "draft",
      });
      url = published.url;
      remoteRef = published.postId;
    }

    const supabase = await authed();
    const mark = await supabase.schema("app").rpc("mark_website_layout_published", {
      p_tenant_id: tenantId,
      p_layout_id: layoutId,
      p_remote_ref: remoteRef,
    });
    if (mark.error) return { ok: false, error: migrationMsg(mark.error.message) };

    revalidate(tenantId);
    return { ok: true, data: { url, remoteRef } };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Publiceren mislukt" };
  }
}

export async function getWebsiteEditorIntegrationStatusAction(tenantId: string): Promise<
  ActionResult<{ blogger: boolean; wordpress: boolean }>
> {
  const supabase = await authed();
  const [b, w] = await Promise.all([
    supabase.schema("app").rpc("get_tenant_integration_public", {
      p_tenant_id: tenantId,
      p_provider: "blogger",
    }),
    supabase.schema("app").rpc("get_tenant_integration_public", {
      p_tenant_id: tenantId,
      p_provider: "wordpress",
    }),
  ]);
  return {
    ok: true,
    data: {
      blogger: Boolean(parseBloggerPublic(b.data).connected),
      wordpress: Boolean(parseWordPressPublic(w.data).connected),
    },
  };
}

export async function loadWebsiteEditorBrandAction(
  tenantId: string,
): Promise<ActionResult<ClientBrand | null>> {
  const brand = await loadClientBrandAction(tenantId);
  if (!brand.ok) return { ok: false, error: brand.error };
  return { ok: true, data: brand.data?.brand ?? null };
}
