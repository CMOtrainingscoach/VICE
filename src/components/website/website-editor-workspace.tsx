"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ClientBrand } from "@/lib/brand/types";
import {
  emptyLayoutDocument,
  parseLayoutDocument,
  updateNodeInTree,
  type LayoutDocument,
} from "@/lib/website/editor-schema";
import type { WebsiteEditorSettings, WebsiteLayout } from "@/lib/website/editor-types";
import { WebsiteEditorAiPanel } from "@/components/website/website-editor-ai-panel";
import { WebsiteEditorCanvas } from "@/components/website/website-editor-canvas";
import { WebsiteEditorInspector } from "@/components/website/website-editor-inspector";
import { WebsiteEditorPublish } from "@/components/website/website-editor-publish";
import { WebsiteEditorSetup } from "@/components/website/website-editor-setup";
import { WebsiteLayoutPreview } from "@/components/website/website-layout-preview";
import {
  WebsiteFullscreenEditor,
  WebsiteFullscreenEditorTrigger,
} from "@/components/website/website-fullscreen-editor";
import { saveWebsiteLayoutAction } from "@/modules/website/editor-actions";

export function WebsiteEditorWorkspace({
  tenantId,
  initialSettings,
  initialLayouts,
  integrations,
  brand,
  loadError,
}: {
  tenantId: string;
  initialSettings: WebsiteEditorSettings;
  initialLayouts: WebsiteLayout[];
  integrations: { blogger: boolean; wordpress: boolean };
  brand: ClientBrand | null;
  loadError?: string;
}) {
  const [settings, setSettings] = useState(initialSettings);
  const [layout, setLayout] = useState<WebsiteLayout | null>(initialLayouts[0] ?? null);
  const [document, setDocument] = useState<LayoutDocument>(() =>
    initialLayouts[0]?.document
      ? parseLayoutDocument(initialLayouts[0].document)
      : emptyLayoutDocument("Homepage"),
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const [saveState, setSaveState] = useState("");
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const selectedNode = useMemo(() => {
    if (!selectedId) return null;
    const walk = (nodes: LayoutDocument["root"]): (typeof document.root)[0] | null => {
      for (const n of nodes) {
        if (n.id === selectedId) return n;
        if (n.children?.length) {
          const found = walk(n.children);
          if (found) return found;
        }
      }
      return null;
    };
    return walk(document.root);
  }, [document, selectedId]);

  const persist = useCallback(
    async (doc: LayoutDocument, current: WebsiteLayout | null) => {
      setSaveState("Opslaan…");
      const result = await saveWebsiteLayoutAction(tenantId, {
        layoutId: current?.id ?? null,
        name: current?.name ?? "Homepage",
        slug: current?.slug ?? "homepage",
        document: doc,
        cms: settings.cms,
        wpBuilder: settings.wpBuilder,
      });
      setSaveState(result.ok ? "Opgeslagen" : result.error);
      if (result.ok && result.data) setLayout(result.data);
    },
    [tenantId, settings.cms, settings.wpBuilder],
  );

  useEffect(() => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      void persist(document, layout);
    }, 1600);
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, [document, layout, persist]);

  function onInspectorChange(props: Record<string, unknown>) {
    if (!selectedId) return;
    setDocument((prev) => ({
      ...prev,
      root: updateNodeInTree(prev.root, selectedId, (node) => ({ ...node, props })),
    }));
  }

  return (
    <div className="space-y-6">
      {loadError ? (
        <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
          {loadError}
        </p>
      ) : null}

      <WebsiteEditorSetup
        tenantId={tenantId}
        settings={settings}
        integrations={integrations}
        onSaved={setSettings}
        onThemeImported={(nextSettings, nextLayout, msg) => {
          setSettings(nextSettings);
          setLayout(nextLayout);
          setDocument(parseLayoutDocument(nextLayout.document));
          setSelectedId(null);
          setSaveState(msg);
        }}
      />

      <WebsiteEditorAiPanel
        tenantId={tenantId}
        settings={settings}
        layoutId={layout?.id ?? null}
        layoutName={layout?.name ?? "Homepage"}
        layoutSlug={layout?.slug ?? "homepage"}
        onProposal={(next) => {
          setLayout(next);
          setDocument(parseLayoutDocument(next.document));
        }}
      />

      <section className="rounded-lg border border-vice-border bg-vice-surface p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-medium text-vice-text">Visuele editor</h2>
          <div className="flex flex-wrap items-center gap-2">
            <WebsiteFullscreenEditorTrigger onOpen={() => setFullscreenOpen(true)} />
            <span className="text-xs text-vice-text-muted">{saveState}</span>
          </div>
        </div>
        <div className="mt-4 grid gap-4 xl:grid-cols-[1fr_280px]">
          <div className="space-y-4">
            <WebsiteEditorCanvas
              document={document}
              selectedId={selectedId}
              onSelect={setSelectedId}
              onChange={setDocument}
            />
            <WebsiteLayoutPreview document={document} brand={brand} />
          </div>
          <WebsiteEditorInspector node={selectedNode} onChange={onInspectorChange} />
        </div>
      </section>

      <WebsiteEditorPublish tenantId={tenantId} layout={layout} />

      <WebsiteFullscreenEditor
        open={fullscreenOpen}
        onClose={() => setFullscreenOpen(false)}
        layoutDocument={document}
        brand={brand}
        selectedId={selectedId}
        onSelect={setSelectedId}
        onDocumentChange={setDocument}
        saveState={saveState}
        selectedNode={selectedNode}
      />
    </div>
  );
}
