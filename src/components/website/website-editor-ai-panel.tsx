"use client";

import { useState } from "react";
import { LoaderCircle, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { WebsiteEditorSettings } from "@/lib/website/editor-types";
import type { WebsiteLayout } from "@/lib/website/editor-types";
import { proposeWebsiteLayoutAction } from "@/modules/website/editor-actions";

export function WebsiteEditorAiPanel({
  tenantId,
  settings,
  layoutId,
  layoutName,
  layoutSlug,
  onProposal,
}: {
  tenantId: string;
  settings: WebsiteEditorSettings;
  layoutId: string | null;
  layoutName: string;
  layoutSlug: string;
  onProposal: (layout: WebsiteLayout) => void;
}) {
  const [name, setName] = useState(layoutName);
  const [slug, setSlug] = useState(layoutSlug);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);

  async function run() {
    if (!settings.cms) {
      setError("Stel eerst CMS in.");
      return;
    }
    if (!confirm) {
      setConfirm(true);
      setError("Bevestig: dit vervangt het huidige canvas.");
      return;
    }
    setBusy(true);
    setError("");
    const result = await proposeWebsiteLayoutAction(tenantId, {
      layoutId,
      name: name.trim() || "Homepage",
      slug: slug.trim() || "homepage",
    });
    setBusy(false);
    setConfirm(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (result.data) onProposal(result.data);
  }

  return (
    <section className="rounded-lg border border-vice-border bg-vice-surface p-5 shadow-sm">
      <h2 className="text-lg font-medium text-vice-text">AI-ontwerp</h2>
      <p className="mt-1 text-sm text-vice-text-muted">
        Gebruikt merkprofiel, strategisch contextbestand, website-geheugen en (optioneel) Blogger-theme.
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div>
          <label className="text-xs text-vice-text-muted">Paginanaam</label>
          <Input value={name} onChange={(e) => setName(e.target.value)} className="mt-1" />
        </div>
        <div>
          <label className="text-xs text-vice-text-muted">Slug</label>
          <Input value={slug} onChange={(e) => setSlug(e.target.value)} className="mt-1 font-mono text-sm" />
        </div>
      </div>
      <Button type="button" className="mt-4" disabled={busy} onClick={() => void run()}>
        {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
        AI ontwerp voorstellen
      </Button>
      {error ? <p className="mt-2 text-sm text-amber-800 dark:text-amber-200">{error}</p> : null}
    </section>
  );
}
