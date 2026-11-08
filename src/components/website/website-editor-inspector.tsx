"use client";

import { Input } from "@/components/ui/input";
import type { LayoutNode } from "@/lib/website/editor-schema";

export function WebsiteEditorInspector({
  node,
  onChange,
}: {
  node: LayoutNode | null;
  onChange: (props: Record<string, unknown>) => void;
}) {
  if (!node) {
    return (
      <div className="rounded-md border border-vice-border bg-vice-bg p-4 text-sm text-vice-text-muted">
        Selecteer een blok in de structuur.
      </div>
    );
  }

  const props = node.props ?? {};

  function set(key: string, value: unknown) {
    onChange({ ...props, [key]: value });
  }

  return (
    <div className="space-y-3 rounded-md border border-vice-border bg-vice-bg p-4">
      <p className="text-xs font-medium uppercase text-vice-text-muted">{node.type}</p>
      {node.type === "heading" || node.type === "text" || node.type === "button" ? (
        <div>
          <label className="text-xs text-vice-text-muted">Tekst</label>
          <Input
            className="mt-1"
            value={String(props.text ?? "")}
            onChange={(e) => set("text", e.target.value)}
          />
        </div>
      ) : null}
      {node.type === "heading" ? (
        <div>
          <label className="text-xs text-vice-text-muted">Niveau</label>
          <select
            className="mt-1 w-full rounded-md border border-vice-border bg-vice-surface px-2 py-1.5 text-sm"
            value={String(props.level ?? 2)}
            onChange={(e) => set("level", Number(e.target.value))}
          >
            {[1, 2, 3, 4].map((n) => (
              <option key={n} value={n}>
                H{n}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      {node.type === "image" ? (
        <>
          <div>
            <label className="text-xs text-vice-text-muted">Afbeelding-URL</label>
            <Input
              className="mt-1 font-mono text-xs"
              value={String(props.src ?? "")}
              onChange={(e) => set("src", e.target.value)}
            />
          </div>
          <div>
            <label className="text-xs text-vice-text-muted">Alt</label>
            <Input className="mt-1" value={String(props.alt ?? "")} onChange={(e) => set("alt", e.target.value)} />
          </div>
        </>
      ) : null}
      {node.type === "button" ? (
        <div>
          <label className="text-xs text-vice-text-muted">Link</label>
          <Input
            className="mt-1 font-mono text-xs"
            value={String(props.href ?? "#")}
            onChange={(e) => set("href", e.target.value)}
          />
        </div>
      ) : null}
      {node.type === "section" ? (
        <>
          <div>
            <label className="text-xs text-vice-text-muted">Padding</label>
            <Input
              className="mt-1"
              value={String(props.padding ?? "")}
              onChange={(e) => set("padding", e.target.value)}
            />
          </div>
          <div>
            <label className="text-xs text-vice-text-muted">Achtergrondkleur</label>
            <Input
              className="mt-1 font-mono text-xs"
              placeholder="#ffffff"
              value={String(props.backgroundColor ?? "")}
              onChange={(e) => set("backgroundColor", e.target.value)}
            />
          </div>
        </>
      ) : null}
    </div>
  );
}
