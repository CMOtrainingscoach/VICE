"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { GoogleIntegrationSection } from "@/components/clients/google-integration-section";
import type { BloggerBlog, BloggerPublicStatus } from "@/lib/integrations/blogger";
import type { GoogleAnalyticsPublicStatus } from "@/lib/integrations/google-analytics";
import type { GoogleDocsPublicStatus } from "@/lib/integrations/google-docs";
import type { MetaPublicStatus } from "@/lib/integrations/meta";
import type { SearchConsolePublicStatus } from "@/lib/integrations/search-console";
import type { WordPressPublicStatus } from "@/lib/integrations/wordpress";
import { Input } from "@/components/ui/input";
import {
  disconnectBloggerAction,
  listTenantBloggerBlogsAction,
  saveBloggerDefaultLocationAction,
  selectBloggerBlogAction,
} from "@/modules/integrations/blogger-actions";
import {
  disconnectGoogleAnalyticsAction,
  listTenantGoogleAnalyticsPropertiesAction,
  selectGoogleAnalyticsPropertyAction,
} from "@/modules/integrations/google-analytics-actions";
import {
  disconnectSearchConsoleAction,
  listTenantSearchConsoleSitesAction,
  selectSearchConsoleSiteAction,
} from "@/modules/integrations/search-console-actions";
import { disconnectGoogleDocsAction } from "@/modules/integrations/google-docs-actions";
import {
  disconnectMetaAction,
  listTenantMetaFacebookPagesAction,
  selectMetaFacebookPageAction,
} from "@/modules/integrations/meta-actions";
import Link from "next/link";
import {
  connectWordPressAction,
  disconnectWordPressAction,
} from "@/modules/integrations/wordpress-actions";

const BLOGGER_FLASH: Record<string, string> = {
  connected: "Google Blogger is gekoppeld. Kies hieronder welke blog je wilt gebruiken.",
  denied: "Google-autorisatie geannuleerd.",
  invalid: "Ongeldige OAuth-callback.",
  state: "OAuth-sessie verlopen. Probeer opnieuw te koppelen.",
  token: "Tokenuitwisseling met Google mislukt.",
  save: "Koppeling opslaan mislukt. Controleer of migratie 20260330135100 is toegepast.",
  "not-configured": "Zet GOOGLE_CLIENT_ID en GOOGLE_CLIENT_SECRET in de omgeving.",
  forbidden: "Geen toegang tot deze koppeling.",
};

const GSC_FLASH: Record<string, string> = {
  connected: "Google Search Console is gekoppeld. Kies hieronder welke site VICE mag gebruiken.",
  denied: "Google-autorisatie geannuleerd.",
  invalid: "Ongeldige OAuth-callback.",
  state: "OAuth-sessie verlopen. Probeer opnieuw te koppelen.",
  token: "Tokenuitwisseling met Google mislukt.",
  save: "Koppeling opslaan mislukt. Controleer of migratie 20260330135400 is toegepast.",
  "not-configured": "Zet GOOGLE_CLIENT_ID en GOOGLE_CLIENT_SECRET in de omgeving.",
  forbidden: "Geen toegang tot deze koppeling.",
};

const GDOCS_FLASH: Record<string, string> = {
  connected:
    "Google Drive is gekoppeld. Blader en beheer bestanden onder Documenten → tab Google Drive.",
  denied: "Google-autorisatie geannuleerd.",
  invalid: "Ongeldige OAuth-callback.",
  state: "OAuth-sessie verlopen. Probeer opnieuw te koppelen.",
  token: "Tokenuitwisseling met Google mislukt.",
  save: "Koppeling opslaan mislukt. Controleer of migratie 20260330136421 is toegepast.",
  "not-configured": "Zet GOOGLE_CLIENT_ID en GOOGLE_CLIENT_SECRET in de omgeving.",
  forbidden: "Geen toegang tot deze koppeling.",
  scope:
    "Google heeft geen schrijftoegang tot Drive gegeven. Ontkoppel, koppel opnieuw en accepteer alle gevraagde rechten.",
  "no-refresh":
    "Geen vernieuwingstoken ontvangen. Klik eerst op Ontkoppelen, daarna opnieuw op Koppel Google Drive.",
};

const META_FLASH: Record<string, string> = {
  connected:
    "Meta is gekoppeld. Kies hieronder de Facebook-pagina (en gekoppeld Instagram-account) voor deze klant.",
  denied: "Meta-autorisatie geannuleerd.",
  invalid: "Ongeldige OAuth-callback.",
  state: "OAuth-sessie verlopen. Probeer opnieuw te koppelen.",
  token: "Tokenuitwisseling met Meta mislukt.",
  save: "Koppeling opslaan mislukt. Controleer of migratie 20260330136425 is toegepast.",
  "not-configured": "Zet META_APP_ID en META_APP_SECRET in de omgeving (lokaal .env.local of Vercel → Settings → Environment Variables).",
  "invalid-app-id":
    "META_APP_ID is leeg of ongeldig. Gebruik alleen het numerieke App ID uit Meta → App settings → Basic (niet het App Secret). Herstart dev server of redeploy na wijziging.",
  scopes:
    "Meta-login mislukt door ontbrekende rechten in je app. Ga naar Use cases → Facebook Login en voeg dezelfde permissions toe als in de OAuth-scope (minimaal: public_profile, email, pages_show_list, pages_read_engagement, business_management).",
  forbidden: "Geen toegang tot deze koppeling.",
  "missing-tenant": "Geen klant gekozen.",
};

const GA_FLASH: Record<string, string> = {
  connected: "Google Analytics is gekoppeld. Kies hieronder welke GA4-property VICE mag gebruiken.",
  denied: "Google-autorisatie geannuleerd.",
  invalid: "Ongeldige OAuth-callback.",
  state: "OAuth-sessie verlopen. Probeer opnieuw te koppelen.",
  token: "Tokenuitwisseling met Google mislukt.",
  save: "Koppeling opslaan mislukt. Controleer of migratie 20260330135400 is toegepast.",
  "not-configured": "Zet GOOGLE_CLIENT_ID en GOOGLE_CLIENT_SECRET in de omgeving.",
  forbidden: "Geen toegang tot deze koppeling.",
};

export function TenantIntegrationsPanel({
  tenantId,
  initialBlogger,
  initialSearchConsole,
  initialGoogleAnalytics,
  initialWordPress,
  initialGoogleDocs,
  initialMeta,
  bloggerFlash,
  gscFlash,
  gaFlash,
  gdocsFlash,
  metaFlash,
}: {
  tenantId: string;
  initialBlogger: BloggerPublicStatus;
  initialSearchConsole: SearchConsolePublicStatus;
  initialGoogleAnalytics: GoogleAnalyticsPublicStatus;
  initialWordPress: WordPressPublicStatus;
  initialGoogleDocs: GoogleDocsPublicStatus;
  initialMeta: MetaPublicStatus;
  bloggerFlash?: string | null;
  gscFlash?: string | null;
  gaFlash?: string | null;
  gdocsFlash?: string | null;
  metaFlash?: string | null;
}) {
  const router = useRouter();
  const [blogger, setBlogger] = useState(initialBlogger);
  const [searchConsole, setSearchConsole] = useState(initialSearchConsole);
  const [googleAnalytics, setGoogleAnalytics] = useState(initialGoogleAnalytics);
  const [wordpress, setWordPress] = useState(initialWordPress);
  const [googleDocs, setGoogleDocs] = useState(initialGoogleDocs);
  const [meta, setMeta] = useState(initialMeta);
  const [wpSiteUrl, setWpSiteUrl] = useState(initialWordPress.siteUrl ?? "");
  const [wpUsername, setWpUsername] = useState(initialWordPress.accountEmail ?? "");
  const [wpAppPassword, setWpAppPassword] = useState("");
  const [blogs, setBlogs] = useState<BloggerBlog[]>([]);
  const [defaultLocationName, setDefaultLocationName] = useState(
    initialBlogger.defaultPostLocation?.name ?? "",
  );
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(
    bloggerFlash ? BLOGGER_FLASH[bloggerFlash] ?? null : null,
  );
  const [busy, setBusy] = useState("");

  useEffect(() => {
    setBlogger(initialBlogger);
    setDefaultLocationName(initialBlogger.defaultPostLocation?.name ?? "");
  }, [initialBlogger]);

  useEffect(() => {
    setSearchConsole(initialSearchConsole);
  }, [initialSearchConsole]);

  useEffect(() => {
    setGoogleAnalytics(initialGoogleAnalytics);
  }, [initialGoogleAnalytics]);

  useEffect(() => {
    setWordPress(initialWordPress);
    setWpSiteUrl(initialWordPress.siteUrl ?? "");
    setWpUsername(initialWordPress.accountEmail ?? "");
  }, [initialWordPress]);

  useEffect(() => {
    setGoogleDocs(initialGoogleDocs);
  }, [initialGoogleDocs]);

  useEffect(() => {
    setMeta(initialMeta);
  }, [initialMeta]);

  useEffect(() => {
    if (!blogger.connected) return;
    let cancelled = false;
    void (async () => {
      const result = await listTenantBloggerBlogsAction(tenantId);
      if (cancelled) return;
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setBlogs(result.data ?? []);
    })();
    return () => {
      cancelled = true;
    };
  }, [blogger.connected, tenantId, blogger.updatedAt]);

  async function selectBlog(blog: BloggerBlog) {
    setBusy("select");
    setError(null);
    const result = await selectBloggerBlogAction(tenantId, blog);
    setBusy("");
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (result.data) setBlogger(result.data);
    setMessage(`Blog «${blog.name}» is geselecteerd voor publicatie.`);
    router.refresh();
  }

  async function connectWordPress() {
    setBusy("wp-connect");
    setError(null);
    const result = await connectWordPressAction(tenantId, {
      siteUrl: wpSiteUrl,
      username: wpUsername,
      applicationPassword: wpAppPassword,
    });
    setBusy("");
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (result.data) setWordPress(result.data);
    setWpAppPassword("");
    setMessage("WordPress is gekoppeld.");
    router.refresh();
  }

  async function disconnectWordPress() {
    setBusy("wp-disconnect");
    setError(null);
    const result = await disconnectWordPressAction(tenantId);
    setBusy("");
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setWordPress({
      connected: false,
      status: "disconnected",
      accountEmail: "",
      siteUrl: null,
      siteName: null,
      lastError: "",
    });
    setWpAppPassword("");
    setMessage("WordPress ontkoppeld.");
    router.refresh();
  }

  async function saveDefaultBloggerLocation() {
    setBusy("blogger-location");
    setError(null);
    const result = await saveBloggerDefaultLocationAction(tenantId, {
      name: defaultLocationName.trim(),
    });
    setBusy("");
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (result.data) setBlogger(result.data);
    setMessage("Standaard Blogger-locatie opgeslagen.");
    router.refresh();
  }

  async function disconnectBlogger() {
    setBusy("disconnect");
    setError(null);
    const result = await disconnectBloggerAction(tenantId);
    setBusy("");
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setBlogger({
      connected: false,
      status: "disconnected",
      accountEmail: "",
      blogId: null,
      blogName: null,
      blogUrl: null,
      defaultPostLocation: null,
      lastError: "",
    });
    setBlogs([]);
    setMessage("Google Blogger ontkoppeld.");
    router.refresh();
  }

  const loadMetaPages = useCallback(async () => {
    const result = await listTenantMetaFacebookPagesAction(tenantId);
    if (!result.ok) return { ok: false as const, error: result.error };
    return {
      ok: true as const,
      data: (result.data ?? []).map((page) => ({
        id: page.id,
        title: page.name,
        subtitle: page.instagramUsername
          ? `@${page.instagramUsername}`
          : page.instagramAccountId
            ? "Instagram gekoppeld"
            : "Geen Instagram Business gekoppeld",
      })),
    };
  }, [tenantId]);

  const loadGscSites = useCallback(async () => {
    const result = await listTenantSearchConsoleSitesAction(tenantId);
    if (!result.ok) return { ok: false as const, error: result.error };
    return {
      ok: true as const,
      data: (result.data ?? []).map((site) => ({
        id: site.siteUrl,
        title: site.siteUrl,
        subtitle: site.permissionLevel || undefined,
      })),
    };
  }, [tenantId]);

  const loadGaProperties = useCallback(async () => {
    const result = await listTenantGoogleAnalyticsPropertiesAction(tenantId);
    if (!result.ok) return { ok: false as const, error: result.error };
    return {
      ok: true as const,
      data: (result.data ?? []).map((property) => ({
        id: property.propertyId,
        title: property.propertyName,
        subtitle: property.accountName ? `Account: ${property.accountName}` : undefined,
      })),
    };
  }, [tenantId]);

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-vice-border bg-vice-surface p-6">
        <h2 className="text-lg font-medium text-vice-text">Sitekoppelingen</h2>
        <p className="mt-2 max-w-prose text-sm text-vice-text-muted">
          Koppel externe sites en Google-diensten van deze klant voor publicatie en om later
          zoek- en analyticsdata in VICE te gebruiken.
        </p>
      </section>

      <section className="rounded-lg border border-vice-border bg-vice-surface p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h3 className="text-base font-medium text-vice-text">Google Blogger</h3>
            <p className="mt-1 max-w-prose text-sm text-vice-text-muted">
              Publiceer blogposts vanuit VICE rechtstreeks naar de Blogger-site van de klant.
            </p>
          </div>
          {blogger.connected ? (
            <span className="rounded-md bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-800">
              Gekoppeld
            </span>
          ) : (
            <span className="rounded-md bg-vice-bg px-2 py-1 text-xs font-medium text-vice-text-muted">
              Niet gekoppeld
            </span>
          )}
        </div>

        {message ? <p className="mt-4 text-sm text-vice-text">{message}</p> : null}
        {error ? <p className="mt-4 text-sm text-red-700">{error}</p> : null}
        {blogger.lastError ? <p className="mt-2 text-sm text-red-700">{blogger.lastError}</p> : null}

        {!blogger.connected ? (
          <div className="mt-5">
            <a
              href={`/api/integrations/blogger/connect?tenantId=${encodeURIComponent(tenantId)}`}
              className="inline-flex rounded-md bg-vice-gold px-4 py-2 text-sm font-medium text-white hover:bg-vice-gold-hover"
            >
              Koppel Google Blogger
            </a>
            <p className="mt-3 text-xs text-vice-text-muted">
              Redirect-URI: <code className="text-[11px]">/api/integrations/blogger/callback</code>
            </p>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <p className="text-sm text-vice-text-muted">
              Account: <span className="text-vice-text">{blogger.accountEmail || "onbekend"}</span>
            </p>
            {blogger.blogId ? (
              <p className="text-sm text-vice-text">
                Actieve blog: <strong>{blogger.blogName ?? blogger.blogId}</strong>
                {blogger.blogUrl ? (
                  <>
                    {" "}
                    (
                    <a href={blogger.blogUrl} target="_blank" rel="noreferrer" className="underline">
                      openen
                    </a>
                    )
                  </>
                ) : null}
              </p>
            ) : (
              <p className="text-sm text-amber-800">Kies hieronder welke Blogger-site VICE mag gebruiken.</p>
            )}

            {blogs.length > 0 ? (
              <ul className="divide-y divide-vice-border rounded-md border border-vice-border">
                {blogs.map((blog) => {
                  const active = blog.id === blogger.blogId;
                  return (
                    <li key={blog.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                      <div>
                        <p className="text-sm font-medium text-vice-text">{blog.name}</p>
                        {blog.url ? <p className="text-xs text-vice-text-muted">{blog.url}</p> : null}
                      </div>
                      <Button
                        type="button"
                        variant={active ? "secondary" : "primary"}
                        disabled={busy !== "" || active}
                        onClick={() => void selectBlog(blog)}
                      >
                        {active ? "Geselecteerd" : busy === "select" ? "Bezig…" : "Gebruik deze blog"}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-vice-text-muted">Geen blogs gevonden op dit Google-account.</p>
            )}

            <div className="rounded-md border border-vice-border bg-vice-bg/40 p-4">
              <p className="text-sm font-medium text-vice-text">Standaard locatie voor blogposts</p>
              <p className="mt-1 text-xs text-vice-text-muted">
                Wordt meegestuurd naar het Blogger-locatieveld (per artikel overschrijfbaar in de editor).
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Input
                  value={defaultLocationName}
                  onChange={(e) => setDefaultLocationName(e.target.value)}
                  placeholder="bv. Gent, België"
                  className="max-w-md flex-1"
                />
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy !== ""}
                  onClick={() => void saveDefaultBloggerLocation()}
                >
                  {busy === "blogger-location" ? "Opslaan…" : "Bewaar locatie"}
                </Button>
              </div>
            </div>

            <Button type="button" variant="ghost" disabled={busy !== ""} onClick={() => void disconnectBlogger()}>
              {busy === "disconnect" ? "Bezig…" : "Ontkoppelen"}
            </Button>
          </div>
        )}
      </section>

      <section className="rounded-lg border border-vice-border bg-vice-surface p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h3 className="text-base font-medium text-vice-text">WordPress</h3>
            <p className="mt-1 max-w-prose text-sm text-vice-text-muted">
              Publiceer blogposts via de WordPress REST API met een application password (Gebruikers → Profiel).
            </p>
          </div>
          {wordpress.connected ? (
            <span className="rounded-md bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-800">
              Gekoppeld
            </span>
          ) : (
            <span className="rounded-md bg-vice-bg px-2 py-1 text-xs font-medium text-vice-text-muted">
              Niet gekoppeld
            </span>
          )}
        </div>

        {wordpress.lastError ? <p className="mt-2 text-sm text-red-700">{wordpress.lastError}</p> : null}

        {wordpress.connected ? (
          <div className="mt-5 space-y-3">
            <p className="text-sm text-vice-text">
              Site:{" "}
              <strong>{wordpress.siteName ?? wordpress.siteUrl}</strong>
              {wordpress.siteUrl ? (
                <>
                  {" "}
                  (
                  <a href={wordpress.siteUrl} target="_blank" rel="noreferrer" className="underline">
                    {wordpress.siteUrl}
                  </a>
                  )
                </>
              ) : null}
            </p>
            <p className="text-sm text-vice-text-muted">
              Gebruiker: <span className="text-vice-text">{wordpress.accountEmail || "—"}</span>
            </p>
            <Button type="button" variant="ghost" disabled={busy !== ""} onClick={() => void disconnectWordPress()}>
              {busy === "wp-disconnect" ? "Bezig…" : "Ontkoppelen"}
            </Button>
          </div>
        ) : (
          <div className="mt-5 space-y-3 max-w-md">
            <label className="block text-sm">
              <span className="text-vice-text-muted">Site-URL</span>
              <Input
                className="mt-1"
                placeholder="https://voorbeeld.be"
                value={wpSiteUrl}
                onChange={(e) => setWpSiteUrl(e.target.value)}
              />
            </label>
            <label className="block text-sm">
              <span className="text-vice-text-muted">WordPress-gebruikersnaam</span>
              <Input className="mt-1" value={wpUsername} onChange={(e) => setWpUsername(e.target.value)} />
            </label>
            <label className="block text-sm">
              <span className="text-vice-text-muted">Application password</span>
              <Input
                className="mt-1 font-mono text-sm"
                type="password"
                autoComplete="new-password"
                value={wpAppPassword}
                onChange={(e) => setWpAppPassword(e.target.value)}
              />
            </label>
            <Button type="button" disabled={busy !== ""} onClick={() => void connectWordPress()}>
              {busy === "wp-connect" ? "Verbinden…" : "Koppel WordPress"}
            </Button>
          </div>
        )}
      </section>

      <section className="rounded-lg border border-vice-border bg-vice-surface p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h3 className="text-base font-medium text-vice-text">Google Docs / Drive</h3>
            <p className="mt-1 max-w-prose text-sm text-vice-text-muted">
              Koppel het Google-account van de klant. Bestanden beheer je in{" "}
              <Link href={`/klanten/${tenantId}/documenten?tab=drive`} className="text-vice-gold hover:underline">
                Documenten → Google Drive
              </Link>
              , niet hier.
            </p>
          </div>
          {googleDocs.connected ? (
            <span className="rounded-md bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-800">
              Gekoppeld
            </span>
          ) : (
            <span className="rounded-md bg-vice-bg px-2 py-1 text-xs font-medium text-vice-text-muted">
              Niet gekoppeld
            </span>
          )}
        </div>

        {gdocsFlash ? (
          <p className="mt-4 text-sm text-vice-text">{GDOCS_FLASH[gdocsFlash] ?? null}</p>
        ) : null}
        {googleDocs.lastError ? (
          <p className="mt-2 text-sm text-red-700 dark:text-red-300">{googleDocs.lastError}</p>
        ) : null}

        {!googleDocs.connected ? (
          <div className="mt-5">
            <a
              href={`/api/integrations/google-docs/connect?tenantId=${encodeURIComponent(tenantId)}`}
              className="inline-flex rounded-md bg-vice-gold px-4 py-2 text-sm font-medium text-white hover:bg-vice-gold-hover"
            >
              Koppel Google Drive
            </a>
            <p className="mt-3 text-xs text-vice-text-muted">
              Redirect-URI: <code className="text-[11px]">/api/integrations/google-docs/callback</code>
            </p>
          </div>
        ) : (
          <div className="mt-5 space-y-3">
            <p className="text-sm text-vice-text-muted">
              Account: <span className="text-vice-text">{googleDocs.accountEmail || "onbekend"}</span>
            </p>
            {googleDocs.projectFolderName ? (
              <p className="text-sm text-vice-text">
                Projectmap (AI): <strong>{googleDocs.projectFolderName}</strong>
              </p>
            ) : null}
            <Link
              href={`/klanten/${tenantId}/documenten?tab=drive`}
              className="inline-flex text-sm font-medium text-vice-gold hover:underline"
            >
              Open Google Drive-tab
            </Link>
            <p className="text-xs text-vice-text-muted">
              Werkt mappen aanmaken niet?{" "}
              <a
                href={`/api/integrations/google-docs/connect?tenantId=${encodeURIComponent(tenantId)}`}
                className="font-medium text-vice-gold hover:underline"
              >
                Autoriseer opnieuw
              </a>{" "}
              (schrijftoegang) of ontkoppel eerst en koppel daarna opnieuw.
            </p>
            <div>
              <Button
                type="button"
                variant="ghost"
                disabled={busy !== ""}
                onClick={() => {
                  void (async () => {
                    setBusy("gdocs-disconnect");
                    const result = await disconnectGoogleDocsAction(tenantId);
                    setBusy("");
                    if (result.ok) {
                      setGoogleDocs({
                        connected: false,
                        status: "disconnected",
                        accountEmail: "",
                        projectFolderId: null,
                        projectFolderName: null,
                        projectFolderUrl: null,
                        lastError: "",
                      });
                      setMessage("Google Drive ontkoppeld.");
                      router.refresh();
                    } else setError(result.error);
                  })();
                }}
              >
                {busy === "gdocs-disconnect" ? "Bezig…" : "Ontkoppelen"}
              </Button>
            </div>
          </div>
        )}
      </section>

      <GoogleIntegrationSection
        title="Google Search Console"
        description="Koppel Search Console om later zoekprestaties van de klant in VICE te kunnen gebruiken."
        connected={searchConsole.connected}
        accountEmail={searchConsole.accountEmail}
        selectedId={searchConsole.siteUrl}
        selectedLabel={searchConsole.siteUrl}
        lastError={searchConsole.lastError}
        connectHref={`/api/integrations/search-console/connect?tenantId=${encodeURIComponent(tenantId)}`}
        callbackPathLabel="/api/integrations/search-console/callback"
        connectButtonLabel="Koppel Search Console"
        emptyListMessage="Geen sites gevonden op dit Google-account."
        selectPrompt="Kies hieronder welke site VICE mag gebruiken voor Search Console-data."
        selectedMessage={(label) => `Actieve site: ${label}`}
        disconnectedMessage="Google Search Console ontkoppeld."
        initialFlash={gscFlash}
        flashMessages={GSC_FLASH}
        reloadKey={`${searchConsole.connected}-${searchConsole.updatedAt ?? ""}`}
        onLoadList={loadGscSites}
        onSelect={async (item) => {
          const result = await selectSearchConsoleSiteAction(tenantId, {
            siteUrl: item.id,
            permissionLevel: item.subtitle ?? "",
          });
          if (result.ok && result.data) setSearchConsole(result.data);
          return result.ok ? { ok: true } : { ok: false, error: result.error };
        }}
        onDisconnect={async () => {
          const result = await disconnectSearchConsoleAction(tenantId);
          if (result.ok) {
            setSearchConsole({
              connected: false,
              status: "disconnected",
              accountEmail: "",
              siteUrl: null,
              lastError: "",
            });
          }
          return result.ok ? { ok: true } : { ok: false, error: result.error };
        }}
      />

      <GoogleIntegrationSection
        title="Google Analytics"
        description="Koppel GA4 (read-only) om later bezoekersdata van de klant in VICE te kunnen gebruiken."
        connected={googleAnalytics.connected}
        accountEmail={googleAnalytics.accountEmail}
        selectedId={googleAnalytics.propertyId}
        selectedLabel={googleAnalytics.propertyName}
        lastError={googleAnalytics.lastError}
        connectHref={`/api/integrations/google-analytics/connect?tenantId=${encodeURIComponent(tenantId)}`}
        callbackPathLabel="/api/integrations/google-analytics/callback"
        connectButtonLabel="Koppel Google Analytics"
        emptyListMessage="Geen GA4-properties gevonden op dit Google-account."
        selectPrompt="Kies hieronder welke GA4-property VICE mag gebruiken."
        selectedMessage={(label) => `Actieve property: ${label}`}
        disconnectedMessage="Google Analytics ontkoppeld."
        initialFlash={gaFlash}
        flashMessages={GA_FLASH}
        reloadKey={`${googleAnalytics.connected}-${googleAnalytics.updatedAt ?? ""}`}
        onLoadList={loadGaProperties}
        onSelect={async (item) => {
          const list = await listTenantGoogleAnalyticsPropertiesAction(tenantId);
          const match = list.ok ? list.data?.find((p) => p.propertyId === item.id) : undefined;
          if (!match) return { ok: false, error: "Property niet gevonden" };
          const result = await selectGoogleAnalyticsPropertyAction(tenantId, match);
          if (result.ok && result.data) setGoogleAnalytics(result.data);
          return result.ok ? { ok: true } : { ok: false, error: result.error };
        }}
        onDisconnect={async () => {
          const result = await disconnectGoogleAnalyticsAction(tenantId);
          if (result.ok) {
            setGoogleAnalytics({
              connected: false,
              status: "disconnected",
              accountEmail: "",
              propertyId: null,
              propertyName: null,
              accountId: null,
              lastError: "",
            });
          }
          return result.ok ? { ok: true } : { ok: false, error: result.error };
        }}
      />

      <GoogleIntegrationSection
        title="Meta (Facebook & Instagram)"
        description="Koppel de Facebook-pagina van de klant. VICE toont het gekoppelde Instagram Business-account voor publicatie en analytics (volgende fase)."
        connected={meta.connected}
        accountEmail={meta.accountEmail}
        selectedId={meta.facebookPageId}
        selectedLabel={meta.facebookPageName}
        lastError={meta.lastError}
        connectHref={`/api/integrations/meta/connect?tenantId=${encodeURIComponent(tenantId)}`}
        callbackPathLabel="/api/integrations/meta/callback"
        connectButtonLabel="Koppel Meta"
        emptyListMessage="Geen Facebook-pagina's gevonden waar jij admin van bent."
        selectPrompt="Kies de Facebook-pagina die bij deze klant hoort. Instagram verschijnt als die aan de pagina hangt."
        selectedMessage={(label) => {
          const ig = meta.instagramUsername ? ` — Instagram @${meta.instagramUsername}` : "";
          return `Actieve pagina: ${label}${ig}`;
        }}
        disconnectedMessage="Meta ontkoppeld."
        initialFlash={metaFlash}
        flashMessages={META_FLASH}
        reloadKey={`${meta.connected}-${meta.updatedAt ?? ""}-${meta.facebookPageId ?? ""}`}
        onLoadList={loadMetaPages}
        onSelect={async (item) => {
          const list = await listTenantMetaFacebookPagesAction(tenantId);
          const match = list.ok ? list.data?.find((p) => p.id === item.id) : undefined;
          if (!match) return { ok: false, error: "Pagina niet gevonden" };
          const result = await selectMetaFacebookPageAction(tenantId, match);
          if (result.ok && result.data) setMeta(result.data);
          return result.ok ? { ok: true } : { ok: false, error: result.error };
        }}
        onDisconnect={async () => {
          const result = await disconnectMetaAction(tenantId);
          if (result.ok) {
            setMeta({
              connected: false,
              status: "disconnected",
              accountEmail: "",
              facebookPageId: null,
              facebookPageName: null,
              facebookPageUrl: null,
              instagramAccountId: null,
              instagramUsername: null,
              lastError: "",
            });
          }
          return result.ok ? { ok: true } : { ok: false, error: result.error };
        }}
      />
    </div>
  );
}
