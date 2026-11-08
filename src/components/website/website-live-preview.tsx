"use client";

import type { CSSProperties, ReactNode } from "react";
import type { ClientBrand } from "@/lib/brand/types";
import type { LayoutDocument, LayoutNode } from "@/lib/website/editor-schema";
import { colorByRole, fontFamily } from "@/lib/website/layout-preview-styles";
import { cn } from "@/lib/utils";

function Selectable({
  node,
  selectedId,
  onSelect,
  className,
  style,
  children,
  as: Tag = "div",
}: {
  node: LayoutNode;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
  as?: "div" | "section" | "p";
}) {
  const selected = selectedId === node.id;
  return (
    <Tag
      className={cn(
        "vice-live-block cursor-pointer transition-[box-shadow]",
        selected && "ring-2 ring-vice-gold ring-offset-2 ring-offset-white dark:ring-offset-vice-bg",
        className,
      )}
      style={style}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(node.id);
      }}
    >
      {children}
    </Tag>
  );
}

function LiveNode({
  node,
  brand,
  selectedId,
  onSelect,
  onTextChange,
}: {
  node: LayoutNode;
  brand: ClientBrand | null;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onTextChange: (id: string, text: string) => void;
}) {
  const props = node.props ?? {};

  switch (node.type) {
    case "section": {
      const customBg = typeof props.backgroundColor === "string" ? props.backgroundColor.trim() : "";
      const bg = customBg || colorByRole(brand, String(props.backgroundRole ?? "surface"));
      return (
        <Selectable
          node={node}
          selectedId={selectedId}
          onSelect={onSelect}
          as="section"
          style={{ padding: String(props.padding ?? "32px 16px"), background: bg }}
        >
          {(node.children ?? []).map((child) => (
            <LiveNode
              key={child.id}
              node={child}
              brand={brand}
              selectedId={selectedId}
              onSelect={onSelect}
              onTextChange={onTextChange}
            />
          ))}
        </Selectable>
      );
    }
    case "container":
      return (
        <Selectable
          node={node}
          selectedId={selectedId}
          onSelect={onSelect}
          style={{ maxWidth: String(props.maxWidth ?? "1100px"), margin: "0 auto" }}
        >
          {(node.children ?? []).map((child) => (
            <LiveNode
              key={child.id}
              node={child}
              brand={brand}
              selectedId={selectedId}
              onSelect={onSelect}
              onTextChange={onTextChange}
            />
          ))}
        </Selectable>
      );
    case "column":
      return (
        <Selectable
          node={node}
          selectedId={selectedId}
          onSelect={onSelect}
          style={{ width: String(props.width ?? "100%"), boxSizing: "border-box" }}
        >
          {(node.children ?? []).map((child) => (
            <LiveNode
              key={child.id}
              node={child}
              brand={brand}
              selectedId={selectedId}
              onSelect={onSelect}
              onTextChange={onTextChange}
            />
          ))}
        </Selectable>
      );
    case "heading": {
      const level = Math.min(6, Math.max(1, Number(props.level) || 2));
      const Tag = `h${level}` as "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
      const selected = selectedId === node.id;
      const align = String(props.align ?? "left");
      const color = colorByRole(brand, "primary");
      return (
        <Selectable node={node} selectedId={selectedId} onSelect={onSelect} as="div">
          <Tag
            contentEditable={selected}
            suppressContentEditableWarning
            onBlur={(e) => onTextChange(node.id, e.currentTarget.innerText.trim())}
            style={{
              textAlign: align as CSSProperties["textAlign"],
              color,
              fontFamily: fontFamily(brand, "h1"),
              margin: "0 0 0.5em",
            }}
          >
            {String(props.text ?? "")}
          </Tag>
        </Selectable>
      );
    }
    case "text": {
      const selected = selectedId === node.id;
      return (
        <Selectable node={node} selectedId={selectedId} onSelect={onSelect} as="div">
          <p
            contentEditable={selected}
            suppressContentEditableWarning
            onBlur={(e) => onTextChange(node.id, e.currentTarget.innerText.trim())}
            style={{
              textAlign: (props.align as CSSProperties["textAlign"]) ?? "left",
              fontFamily: fontFamily(brand, "body"),
              lineHeight: 1.6,
              margin: "0 0 1em",
            }}
          >
            {String(props.text ?? "")}
          </p>
        </Selectable>
      );
    }
    case "image": {
      const src = String(props.src ?? "");
      if (!src) return null;
      return (
        <Selectable node={node} selectedId={selectedId} onSelect={onSelect} as="div">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt={String(props.alt ?? "")}
            style={{ maxWidth: String(props.width ?? "100%"), height: "auto", display: "block" }}
          />
        </Selectable>
      );
    }
    case "button": {
      const bg = colorByRole(brand, "primary");
      const selected = selectedId === node.id;
      return (
        <Selectable node={node} selectedId={selectedId} onSelect={onSelect} as="p">
          <span
            contentEditable={selected}
            suppressContentEditableWarning
            onBlur={(e) => onTextChange(node.id, e.currentTarget.innerText.trim())}
            style={{
              display: "inline-block",
              padding: "12px 20px",
              background: bg,
              color: "#fff",
              borderRadius: 4,
            }}
          >
            {String(props.text ?? "Knop")}
          </span>
        </Selectable>
      );
    }
    case "spacer":
      return (
        <Selectable
          node={node}
          selectedId={selectedId}
          onSelect={onSelect}
          style={{ height: String(props.height ?? "24px") }}
          aria-hidden
        />
      );
    default:
      return null;
  }
}

export function WebsiteLivePreview({
  document,
  brand,
  selectedId,
  onSelect,
  onTextChange,
}: {
  document: LayoutDocument;
  brand: ClientBrand | null;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onTextChange: (id: string, text: string) => void;
}) {
  return (
    <article
      className="min-h-[60vh] text-gray-900"
      onClick={(e) => {
        if (e.target === e.currentTarget) onSelect(null);
      }}
    >
      {document.root.map((node) => (
        <LiveNode
          key={node.id}
          node={node}
          brand={brand}
          selectedId={selectedId}
          onSelect={onSelect}
          onTextChange={onTextChange}
        />
      ))}
    </article>
  );
}
