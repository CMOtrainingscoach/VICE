import type { ClientBrand } from "@/lib/brand/types";
import type { LayoutDocument, LayoutNode } from "@/lib/website/editor-schema";
import { colorByRole, fontFamily } from "@/lib/website/layout-preview-styles";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function blockAttrs(node: LayoutNode, interactive: boolean, selectedId: string | null): string {
  if (!interactive) return "";
  const selected = selectedId === node.id;
  return ` data-vice-id="${node.id.replace(/"/g, "")}" data-vice-type="${node.type}" class="vice-block${selected ? " vice-block-selected" : ""}"`;
}

function renderNode(node: LayoutNode, brand: ClientBrand | null, interactive = false, selectedId: string | null = null): string {
  const props = node.props ?? {};
  switch (node.type) {
    case "section": {
      const customBg = typeof props.backgroundColor === "string" ? props.backgroundColor.trim() : "";
      const bg = customBg || colorByRole(brand, String(props.backgroundRole ?? "surface"));
      const pad = String(props.padding ?? "32px 16px");
      const inner = (node.children ?? []).map((c) => renderNode(c, brand, interactive, selectedId)).join("");
      return `<section${blockAttrs(node, interactive, selectedId)} style="padding:${escapeHtml(pad)};background:${escapeHtml(bg)}">${inner}</section>`;
    }
    case "container": {
      const max = String(props.maxWidth ?? "1100px");
      const inner = (node.children ?? []).map((c) => renderNode(c, brand, interactive, selectedId)).join("");
      return `<div${blockAttrs(node, interactive, selectedId)} style="max-width:${escapeHtml(max)};margin:0 auto">${inner}</div>`;
    }
    case "column": {
      const width = String(props.width ?? "100%");
      const inner = (node.children ?? []).map((c) => renderNode(c, brand, interactive, selectedId)).join("");
      return `<div${blockAttrs(node, interactive, selectedId)} style="width:${escapeHtml(width)};box-sizing:border-box">${inner}</div>`;
    }
    case "heading": {
      const level = Math.min(6, Math.max(1, Number(props.level) || 2));
      const text = escapeHtml(String(props.text ?? ""));
      const align = String(props.align ?? "left");
      const color = colorByRole(brand, "primary");
      const tag = `h${level}`;
      return `<${tag}${blockAttrs(node, interactive, selectedId)} style="text-align:${escapeHtml(align)};color:${escapeHtml(color)};font-family:${escapeHtml(fontFamily(brand, "h1"))};margin:0 0 0.5em">${text}</${tag}>`;
    }
    case "text": {
      const text = escapeHtml(String(props.text ?? "")).replace(/\n/g, "<br/>");
      const align = String(props.align ?? "left");
      return `<p${blockAttrs(node, interactive, selectedId)} style="text-align:${escapeHtml(align)};font-family:${escapeHtml(fontFamily(brand, "body"))};line-height:1.6;margin:0 0 1em">${text}</p>`;
    }
    case "image": {
      const src = escapeHtml(String(props.src ?? ""));
      const alt = escapeHtml(String(props.alt ?? ""));
      if (!src) return "";
      const width = String(props.width ?? "100%");
      return `<img${blockAttrs(node, interactive, selectedId)} src="${src}" alt="${alt}" style="max-width:${escapeHtml(width)};height:auto;display:block" />`;
    }
    case "button": {
      const text = escapeHtml(String(props.text ?? "Knop"));
      const href = escapeHtml(String(props.href ?? "#"));
      const bg = colorByRole(brand, "primary");
      return `<p${blockAttrs(node, interactive, selectedId)}><a href="${href}" style="display:inline-block;padding:12px 20px;background:${escapeHtml(bg)};color:#fff;text-decoration:none;border-radius:4px">${text}</a></p>`;
    }
    case "spacer": {
      const height = String(props.height ?? "24px");
      return `<div${blockAttrs(node, interactive, selectedId)} style="height:${escapeHtml(height)}" aria-hidden="true"></div>`;
    }
    default:
      return "";
  }
}

export function renderLayoutHtml(document: LayoutDocument, brand: ClientBrand | null): string {
  const body = document.root.map((n) => renderNode(n, brand)).join("\n");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/></head><body style="margin:0">${body}</body></html>`;
}

export function renderLayoutBodyFragment(
  document: LayoutDocument,
  brand: ClientBrand | null,
  options?: { interactive?: boolean; selectedId?: string | null },
): string {
  const interactive = Boolean(options?.interactive);
  const selectedId = options?.selectedId ?? null;
  return document.root.map((n) => renderNode(n, brand, interactive, selectedId)).join("\n");
}
