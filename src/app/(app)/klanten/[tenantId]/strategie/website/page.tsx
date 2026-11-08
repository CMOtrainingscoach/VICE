import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  WebsiteSectionTabs,
  type WebsiteSectionTab,
} from "@/components/website/website-section-tabs";
import { WebsiteCrawlWorkspace } from "@/components/website/website-crawl-workspace";
import { WebsiteEditorWorkspace } from "@/components/website/website-editor-workspace";
import { WebsiteOverviewPanel } from "@/components/website/website-overview-panel";
import { emptyWebsiteCrawlSettings } from "@/lib/website/crawl-parse";
import type { WebsiteEditorSettings, WebsiteLayout } from "@/lib/website/editor-types";
import { parseLayoutDocument } from "@/lib/website/editor-schema";
import { getUserAppContext } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { loadWebsiteCrawlAction, loadWebsiteCrawlOverviewAction } from "@/modules/website/crawl-actions";
import {
  getWebsiteEditorIntegrationStatusAction,
  listWebsiteLayoutsAction,
  loadWebsiteEditorBrandAction,
  loadWebsiteEditorSettingsAction,
} from "@/modules/website/editor-actions";

export const maxDuration = 300;

function parseTab(raw: string | undefined): WebsiteSectionTab {
  if (raw === "crawl") return "crawl";
  if (raw === "editor") return "editor";
  return "overzicht";
}

export default async function StrategyWebsitePage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantId: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { tenantId } = await params;
  const { tab: tabRaw } = await searchParams;
  const tab = parseTab(tabRaw);

  const ctx = await getUserAppContext();
  if (!ctx) redirect("/login");
  if (!ctx.isPlatformAdmin) redirect(`/klanten/${tenantId}`);

  const supabase = await createClient();
  const { data: tenantData } = await supabase
    .schema("app")
    .from("my_tenants")
    .select("name, website")
    .eq("id", tenantId)
    .maybeSingle();
  if (!tenantData) notFound();

  const website = tenantData.website?.trim() || "";
  const strategieHref = `/klanten/${tenantId}/strategie`;

  const overviewLoad = tab === "overzicht" ? await loadWebsiteCrawlOverviewAction(tenantId) : null;
  const crawlLoad = tab === "crawl" ? await loadWebsiteCrawlAction(tenantId) : null;
  const crawlSettings =
    crawlLoad?.ok && crawlLoad.data
      ? crawlLoad.data.settings
      : overviewLoad?.ok && overviewLoad.data
        ? overviewLoad.data
        : emptyWebsiteCrawlSettings();
  const crawlPages = crawlLoad?.ok && crawlLoad.data ? crawlLoad.data.pages : [];
  const crawlError =
    (overviewLoad && !overviewLoad.ok ? overviewLoad.error : "") ||
    (crawlLoad && !crawlLoad.ok ? crawlLoad.error : "");

  const editorLoad =
    tab === "editor"
      ? await Promise.all([
          loadWebsiteEditorSettingsAction(tenantId),
          listWebsiteLayoutsAction(tenantId),
          getWebsiteEditorIntegrationStatusAction(tenantId),
          loadWebsiteEditorBrandAction(tenantId),
        ])
      : null;

  const editorSettings: WebsiteEditorSettings =
    editorLoad?.[0].ok && editorLoad[0].data
      ? editorLoad[0].data
      : {
          cms: null,
          wpBuilder: null,
          bloggerThemePath: "",
          bloggerThemeName: "",
          themeSummary: {},
          updatedAt: null,
        };

  let editorLayouts: WebsiteLayout[] = [];
  if (editorLoad?.[1].ok && editorLoad[1].data?.length) {
    const { loadWebsiteLayoutAction } = await import("@/modules/website/editor-actions");
    editorLayouts = await Promise.all(
      editorLoad[1].data.map(async (summary) => {
        const full = await loadWebsiteLayoutAction(tenantId, summary.id);
        if (full.ok && full.data) return full.data;
        return { ...summary, document: parseLayoutDocument({ version: 1, root: [] }) };
      }),
    );
  }

  const editorError =
    editorLoad && !editorLoad[0].ok
      ? editorLoad[0].error
      : editorLoad && !editorLoad[1].ok
        ? editorLoad[1].error
        : "";
  const editorIntegrations =
    editorLoad?.[2].ok && editorLoad[2].data ? editorLoad[2].data : { blogger: false, wordpress: false };
  const editorBrand = editorLoad?.[3].ok ? (editorLoad[3].data ?? null) : null;

  return (
    <div className="mx-auto max-w-5xl px-6 py-10 md:px-10">
      <nav className="mb-4 text-sm text-vice-text-muted">
        <Link href="/klanten" className="hover:text-vice-text">
          Klanten
        </Link>
        <span className="mx-2">/</span>
        <Link href={`/klanten/${tenantId}`} className="hover:text-vice-text">
          {tenantData.name}
        </Link>
        <span className="mx-2">/</span>
        <Link href={strategieHref} className="hover:text-vice-text">
          Strategische audit
        </Link>
        <span className="mx-2">/</span>
        <span className="text-vice-text">Website</span>
      </nav>

      <header className="mb-2">
        <h1 className="text-3xl font-semibold text-vice-text">Website</h1>
        <p className="mt-2 max-w-prose text-sm text-vice-text-muted">
          Sitemap, crawl, pagina-geheugen en website-editor voor deze klant.
        </p>
      </header>

      <WebsiteSectionTabs tenantId={tenantId} tab={tab} />

      {tab === "overzicht" ? (
        <WebsiteOverviewPanel
          tenantId={tenantId}
          website={website}
          settings={crawlSettings}
          crawlError={crawlError || undefined}
        />
      ) : tab === "crawl" ? (
        <>
          {crawlError ? (
            <p className="mb-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
              {crawlError}
            </p>
          ) : null}
          <WebsiteCrawlWorkspace
            tenantId={tenantId}
            tenantWebsite={website}
            initialSettings={crawlSettings}
            initialPages={crawlPages}
          />
        </>
      ) : (
        <WebsiteEditorWorkspace
          tenantId={tenantId}
          initialSettings={editorSettings}
          initialLayouts={editorLayouts}
          integrations={editorIntegrations}
          brand={editorBrand}
          loadError={editorError || undefined}
        />
      )}
    </div>
  );
}
