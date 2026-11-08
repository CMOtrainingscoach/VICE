"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Maximize2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ClientBrand } from "@/lib/brand/types";
import type { LayoutDocument, LayoutNode } from "@/lib/website/editor-schema";
import { updateNodeInTree } from "@/lib/website/editor-schema";
import { WebsiteEditorInspector } from "@/components/website/website-editor-inspector";
import { WebsiteLivePreview } from "@/components/website/website-live-preview";

export function WebsiteFullscreenEditorTrigger({ onOpen }: { onOpen: () => void }) {
  return (
    <Button type="button" variant="secondary" onClick={onOpen}>
      <Maximize2 className="size-4" />
      Volledig scherm editor
    </Button>
  );
}

export function WebsiteFullscreenEditor({
  open,
  onClose,
  layoutDocument,
  brand,
  selectedId,
  onSelect,
  onDocumentChange,
  saveState,
  selectedNode,
}: {
  open: boolean;
  onClose: () => void;
  layoutDocument: LayoutDocument;
  brand: ClientBrand | null;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onDocumentChange: (doc: LayoutDocument) => void;
  saveState: string;
  selectedNode: LayoutNode | null;
}) {
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  function onInspectorChange(props: Record<string, unknown>) {
    if (!selectedId) return;
    onDocumentChange({
      ...layoutDocument,
      root: updateNodeInTree(layoutDocument.root, selectedId, (node) => ({ ...node, props })),
    });
  }

  function onTextChange(id: string, text: string) {
    onDocumentChange({
      ...layoutDocument,
      root: updateNodeInTree(layoutDocument.root, id, (node) => ({
        ...node,
        props: { ...node.props, text },
      })),
    });
  }

  return createPortal(
    <div className="fixed inset-0 z-[200] flex flex-col bg-vice-bg">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-vice-border bg-vice-surface px-4 py-3">
        <div>
          <h2 className="text-base font-medium text-vice-text">Live website-editor</h2>
          <p className="text-xs text-vice-text-muted">
            Klik op een blok om te selecteren. Bewerk tekst direct op de pagina. {saveState}
          </p>
        </div>
        <Button type="button" variant="secondary" onClick={onClose}>
          <X className="size-4" />
          Sluiten
        </Button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="min-h-0 flex-1 overflow-y-auto bg-neutral-200 p-4 dark:bg-neutral-950">
          <div className="mx-auto min-h-full max-w-[1140px] bg-white shadow-xl dark:bg-white">
            <WebsiteLivePreview
              document={layoutDocument}
              brand={brand}
              selectedId={selectedId}
              onSelect={onSelect}
              onTextChange={onTextChange}
            />
          </div>
        </div>
        <aside className="w-full shrink-0 border-t border-vice-border bg-vice-surface p-4 lg:w-80 lg:border-l lg:border-t-0">
          <p className="mb-2 text-xs font-medium uppercase text-vice-text-muted">Eigenschappen</p>
          <WebsiteEditorInspector node={selectedNode} onChange={onInspectorChange} />
        </aside>
      </div>
    </div>,
    document.body,
  );
}
