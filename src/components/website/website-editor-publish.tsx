"use client";

import { useState } from "react";
import { Download, LoaderCircle, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { WebsiteLayout } from "@/lib/website/editor-types";
import { exportWebsiteLayoutJsonAction, publishWebsiteLayoutAction } from "@/modules/website/editor-actions";

function downloadText(fileName: string, content: string) {
  const blob = new Blob([content], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

export function WebsiteEditorPublish({
  tenantId,
  layout,
}: {
  tenantId: string;
  layout: WebsiteLayout | null;
}) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function exportJson() {
    if (!layout?.id) return;
    setBusy("export");
    setError("");
    const result = await exportWebsiteLayoutJsonAction(tenantId, layout.id);
    setBusy("");
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (!result.data) return;
    downloadText(result.data.fileName, result.data.content);
    setMessage(
      result.data.format === "avada"
        ? "Avada-export gedownload (beta — plak in Fusion Code Block)."
        : "Elementor JSON gedownload.",
    );
  }

  async function publish(asDraft: boolean) {
    if (!layout?.id) return;
    setBusy("publish");
    setError("");
    const result = await publishWebsiteLayoutAction(tenantId, layout.id, { asDraft });
    setBusy("");
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setMessage(asDraft ? "Concept gepubliceerd." : `Live gepubliceerd: ${result.data?.url ?? ""}`);
  }

  if (!layout?.id) {
    return (
      <p className="text-sm text-vice-text-muted">Sla eerst een layout op om te exporteren of publiceren.</p>
    );
  }

  return (
    <section className="rounded-lg border border-vice-border bg-vice-surface p-5 shadow-sm">
      <h2 className="text-lg font-medium text-vice-text">Exporteren &amp; publiceren</h2>
      <p className="mt-1 text-sm text-vice-text-muted">
        Download builder-JSON of publiceer naar gekoppeld CMS. Blogger kan geen volledig theme via API vervangen.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button type="button" variant="secondary" disabled={Boolean(busy)} onClick={() => void exportJson()}>
          {busy === "export" ? <LoaderCircle className="size-4 animate-spin" /> : <Download className="size-4" />}
          Download JSON
        </Button>
        <Button type="button" variant="secondary" disabled={Boolean(busy)} onClick={() => void publish(true)}>
          Concept op CMS
        </Button>
        <Button type="button" disabled={Boolean(busy)} onClick={() => void publish(false)}>
          {busy === "publish" ? <LoaderCircle className="size-4 animate-spin" /> : <Upload className="size-4" />}
          Publiceren
        </Button>
      </div>
      {layout.remoteRef ? (
        <p className="mt-2 text-xs text-vice-text-muted">
          Laatste remote ID: {layout.remoteRef}
          {layout.publishedAt ? ` · ${layout.publishedAt}` : ""}
        </p>
      ) : null}
      {message ? <p className="mt-2 text-sm text-emerald-700 dark:text-emerald-300">{message}</p> : null}
      {error ? <p className="mt-2 text-sm text-red-700 dark:text-red-300">{error}</p> : null}
    </section>
  );
}
