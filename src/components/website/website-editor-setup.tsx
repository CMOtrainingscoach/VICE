"use client";

import { useState } from "react";
import Link from "next/link";
import { LoaderCircle, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { WebsiteEditorSettings, WebsiteWpBuilder } from "@/lib/website/editor-types";
import type { WebsiteLayout } from "@/lib/website/editor-types";
import {
  reimportBloggerThemeLayoutAction,
  saveWebsiteEditorCmsAction,
  uploadBloggerThemeAction,
} from "@/modules/website/editor-actions";

export function WebsiteEditorSetup({
  tenantId,
  settings,
  integrations,
  onSaved,
  onThemeImported,
}: {
  tenantId: string;
  settings: WebsiteEditorSettings;
  integrations: { blogger: boolean; wordpress: boolean };
  onSaved: (settings: WebsiteEditorSettings) => void;
  onThemeImported?: (settings: WebsiteEditorSettings, layout: WebsiteLayout, message: string) => void;
}) {
  const [cms, setCms] = useState(settings.cms ?? "");
  const [wpBuilder, setWpBuilder] = useState<WebsiteWpBuilder>(settings.wpBuilder ?? "elementor");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function saveCms() {
    if (!cms) {
      setError("Kies Blogger of WordPress.");
      return;
    }
    setBusy("cms");
    setError("");
    const result = await saveWebsiteEditorCmsAction(tenantId, {
      cms,
      wpBuilder: cms === "wordpress" ? wpBuilder : "",
    });
    setBusy("");
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (result.data) {
      onSaved(result.data);
      setMessage("CMS-instellingen opgeslagen.");
    }
  }

  async function onThemeFile(file: File | null) {
    if (!file) return;
    setBusy("theme");
    setError("");
    const form = new FormData();
    form.set("file", file);
    const result = await uploadBloggerThemeAction(tenantId, form);
    setBusy("");
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (result.data) {
      onSaved(result.data.settings);
      onThemeImported?.(result.data.settings, result.data.layout, result.data.importMessage);
      setMessage(`${result.data.importMessage} (${result.data.settings.bloggerThemeName})`);
    }
  }

  async function reimportTheme() {
    setBusy("reimport");
    setError("");
    const result = await reimportBloggerThemeLayoutAction(tenantId);
    setBusy("");
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (result.data) {
      onSaved(result.data.settings);
      onThemeImported?.(result.data.settings, result.data.layout, result.data.importMessage);
      setMessage(result.data.importMessage);
    }
  }

  return (
    <section className="rounded-lg border border-vice-border bg-vice-surface p-5 shadow-sm">
      <h2 className="text-lg font-medium text-vice-text">CMS &amp; theme</h2>
      <p className="mt-1 text-sm text-vice-text-muted">
        Koppel accounts in{" "}
        <Link href={`/klanten/${tenantId}?tab=instellingen`} className="text-vice-gold hover:underline">
          Instellingen
        </Link>
        .
      </p>

      <div className="mt-4 flex flex-wrap gap-4">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="radio"
            name="cms"
            checked={cms === "blogger"}
            onChange={() => setCms("blogger")}
          />
          Blogger {integrations.blogger ? "✓" : "(niet gekoppeld)"}
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="radio"
            name="cms"
            checked={cms === "wordpress"}
            onChange={() => setCms("wordpress")}
          />
          WordPress {integrations.wordpress ? "✓" : "(niet gekoppeld)"}
        </label>
      </div>

      {cms === "wordpress" ? (
        <div className="mt-3">
          <label className="text-sm text-vice-text-muted">Page builder</label>
          <select
            className="mt-1 block rounded-md border border-vice-border bg-vice-bg px-2 py-1.5 text-sm"
            value={wpBuilder}
            onChange={(e) => setWpBuilder(e.target.value === "avada" ? "avada" : "elementor")}
          >
            <option value="elementor">Elementor</option>
            <option value="avada">Avada (beta-export)</option>
          </select>
        </div>
      ) : null}

      {cms === "blogger" ? (
        <div className="mt-4">
          <p className="text-sm text-vice-text-muted">Upload bestaand Blogger-theme (.xml) voor AI-context.</p>
          {settings.bloggerThemeName ? (
            <p className="mt-1 text-xs text-vice-text">
              Huidig: {settings.bloggerThemeName}
              {typeof settings.themeSummary.importSectionCount === "number"
                ? ` · ${settings.themeSummary.importSectionCount} secties in editor`
                : ""}
            </p>
          ) : null}
          <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-sm text-vice-gold">
            <Upload className="size-4" />
            Theme uploaden
            <input
              type="file"
              accept=".xml,text/xml,application/xml"
              className="hidden"
              disabled={Boolean(busy)}
              onChange={(e) => void onThemeFile(e.target.files?.[0] ?? null)}
            />
          </label>
          {settings.bloggerThemePath ? (
            <Button
              type="button"
              variant="secondary"
              className="mt-2"
              disabled={Boolean(busy)}
              onClick={() => void reimportTheme()}
            >
              Theme opnieuw in editor laden
            </Button>
          ) : null}
        </div>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-2">
        <Button type="button" disabled={Boolean(busy)} onClick={() => void saveCms()}>
          {busy === "cms" ? <LoaderCircle className="size-4 animate-spin" /> : null}
          Opslaan
        </Button>
      </div>

      {message ? <p className="mt-2 text-sm text-emerald-700 dark:text-emerald-300">{message}</p> : null}
      {error ? <p className="mt-2 text-sm text-red-700 dark:text-red-300">{error}</p> : null}
    </section>
  );
}
