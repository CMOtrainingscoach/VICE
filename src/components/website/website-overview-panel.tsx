import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, Globe, Layers, Brain, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { WebsiteCrawlSettings } from "@/lib/website/crawl-types";

const CRAWL_TIME_ZONE = "Europe/Brussels";

const FREQUENCY_LABELS: Record<WebsiteCrawlSettings["crawlFrequency"], string> = {
  manual: "Handmatig",
  weekly: "Wekelijks",
  monthly: "Maandelijks",
};

function formatWhen(iso: string | null): string {
  if (!iso) return "Nog niet opgehaald";
  try {
    return new Intl.DateTimeFormat("nl-BE", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: CRAWL_TIME_ZONE,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function WebsiteOverviewPanel({
  tenantId,
  website,
  settings,
  crawlError,
}: {
  tenantId: string;
  website: string;
  settings: WebsiteCrawlSettings;
  crawlError?: string;
}) {
  const crawlHref = `/klanten/${tenantId}/strategie/website?tab=crawl`;
  const pendingOrFailed = Math.max(0, settings.pageCount - settings.crawledCount);
  const hasCrawl = settings.pageCount > 0;

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-vice-border bg-vice-surface p-6 shadow-sm">
        <div className="flex flex-wrap items-start gap-3">
          <Globe className="mt-0.5 size-5 shrink-0 text-vice-gold" aria-hidden />
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-medium text-vice-text">Klantwebsite</h2>
            {website ? (
              <p className="mt-2 text-sm">
                <a
                  href={website.startsWith("http") ? website : `https://${website}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-vice-gold hover:underline"
                >
                  {website}
                </a>
                <span className="text-vice-text-muted"> — uit klantgegevens.</span>
              </p>
            ) : (
              <p className="mt-2 text-sm text-vice-text-muted">
                Nog geen URL ingesteld. Vul de website in bij{" "}
                <Link href={`/klanten/${tenantId}`} className="text-vice-gold hover:underline">
                  klantoverzicht → Gegevens
                </Link>
                .
              </p>
            )}
          </div>
        </div>
      </section>

      {crawlError ? (
        <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
          {crawlError}
        </p>
      ) : null}

      <section className="rounded-lg border border-vice-border bg-vice-surface p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-medium text-vice-text">Websitegeheugen</h2>
            <p className="mt-1 max-w-prose text-sm text-vice-text-muted">
              Pagina&apos;s uit de sitemap die VICE mag gebruiken als context voor audits en AI. Beheer de lijst en
              schakelaars in{" "}
              <Link href={crawlHref} className="text-vice-gold hover:underline">
                Website crawl
              </Link>
              .
            </p>
          </div>
          <Button asChild variant="secondary" className="shrink-0">
            <Link href={crawlHref}>
              Naar Website crawl
              <ArrowRight className="size-4" />
            </Link>
          </Button>
        </div>

        <dl className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            icon={<Layers className="size-4 text-vice-gold" />}
            label="Pagina's in sitemap"
            value={String(settings.pageCount)}
          />
          <StatCard
            icon={<CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />}
            label="Gecrawld"
            value={String(settings.crawledCount)}
            hint={pendingOrFailed > 0 ? `${pendingOrFailed} open / mislukt` : undefined}
          />
          <StatCard
            icon={<Brain className="size-4 text-vice-gold" />}
            label="In geheugen"
            value={String(settings.memoryCount)}
          />
          <div className="rounded-md border border-vice-border bg-vice-bg px-4 py-3">
            <dt className="text-xs font-medium uppercase tracking-wide text-vice-text-muted">Laatst opgehaald</dt>
            <dd className="mt-1 text-sm font-medium text-vice-text" suppressHydrationWarning>
              {formatWhen(settings.lastFetchedAt)}
            </dd>
            <dd className="mt-0.5 text-xs text-vice-text-muted">
              Frequentie: {FREQUENCY_LABELS[settings.crawlFrequency]}
            </dd>
          </div>
        </dl>

        {settings.sitemapUrl ? (
          <p className="mt-4 truncate font-mono text-xs text-vice-text-muted" title={settings.sitemapUrl}>
            Sitemap: {settings.sitemapUrl}
          </p>
        ) : null}

        {!hasCrawl ? (
          <p className="mt-4 rounded-md border border-dashed border-vice-border bg-vice-bg px-4 py-3 text-sm text-vice-text-muted">
            Nog geen crawl. Stel een sitemap in en haal pagina&apos;s op via{" "}
            <Link href={crawlHref} className="text-vice-gold hover:underline">
              Website crawl
            </Link>
            .
          </p>
        ) : null}
      </section>
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
  hint,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="rounded-md border border-vice-border bg-vice-bg px-4 py-3">
      <dt className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-vice-text-muted">
        {icon}
        {label}
      </dt>
      <dd className="mt-1 text-2xl font-semibold tabular-nums text-vice-text">{value}</dd>
      {hint ? <dd className="mt-0.5 text-xs text-vice-text-muted">{hint}</dd> : null}
    </div>
  );
}
