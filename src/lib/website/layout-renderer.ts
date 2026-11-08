import type { ClientBrand } from "@/lib/brand/types";
import type { LayoutDocument, LayoutNode } from "@/lib/website/editor-schema";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function colorByRole(brand: ClientBrand | null, role: string): string {
  if (!brand) return "#333333";
  const match = brand.colors.find((c) => c.role === role || c.id === role);
  if (match?.hex) return match.hex;
  return brand.colors[0]?.hex ?? "#333333";
}

function fontFamily(brand: ClientBrand | null, role: "h1" | "body"): string {
  const typo = brand?.typography?.[role];
  return typo?.family ? `${typo.family}, sans-serif` : "system-ui, sans-serif";
}

function renderNode(node: LayoutNode, brand: ClientBrand | null): string {
  const props = node.props ?? {};
  switch (node.type) {
    case "section": {
      const bg = colorByRole(brand, String(props.backgroundRole ?? "surface"));
      const pad = String(props.padding ?? "32px 16px");
      const inner = (node.children ?? []).map((c) => renderNode(c, brand)).join("");
      return `<section style="padding:${escapeHtml(pad)};background:${escapeHtml(bg)}">${inner}</section>`;
    }
    case "container": {
      const max = String(props.maxWidth ?? "1100px");
      const inner = (node.children ?? []).map((c) => renderNode(c, brand)).join("");
      return `<div style="max-width:${escapeHtml(max)};margin:0 auto">${inner}</div>`;
    }
    case "column": {
      const width = String(props.width ?? "100%");
      const inner = (node.children ?? []).map((c) => renderNode(c, brand)).join("");
      return `<div style="width:${escapeHtml(width)};box-sizing:border-box">${inner}</div>`;
    }
    case "heading": {
      const level = Math.min(6, Math.max(1, Number(props.level) || 2));
      const text = escapeHtml(String(props.text ?? ""));
      const align = String(props.align ?? "left");
      const color = colorByRole(brand, "primary");
      const tag = `h${level}`;
      return `<${tag} style="text-align:${escapeHtml(align)};color:${escapeHtml(color)};font-family:${escapeHtml(fontFamily(brand, "h1"))};margin:0 0 0.5em">${text}</${tag}>`;
    }
    case "text": {
      const text = escapeHtml(String(props.text ?? "")).replace(/\n/g, "<br/>");
      const align = String(props.align ?? "left");
      return `<p style="text-align:${escapeHtml(align)};font-family:${escapeHtml(fontFamily(brand, "body"))};line-height:1.6;margin:0 0 1em">${text}</p>`;
    }
    case "image": {
      const src = escapeHtml(String(props.src ?? ""));
      const alt = escapeHtml(String(props.alt ?? ""));
      if (!src) return "";
      const width = String(props.width ?? "100%");
      return `<img src="${src}" alt="${alt}" style="max-width:${escapeHtml(width)};height:auto;display:block" />`;
    }
    case "button": {
      const text = escapeHtml(String(props.text ?? "Knop"));
      const href = escapeHtml(String(props.href ?? "#"));
      const bg = colorByRole(brand, "primary");
      return `<p><a href="${href}" style="display:inline-block;padding:12px 20px;background:${escapeHtml(bg)};color:#fff;text-decoration:none;border-radius:4px">${text}</a></p>`;
    }
    case "spacer": {
      const height = String(props.height ?? "24px");
      return `<div style="height:${escapeHtml(height)}" aria-hidden="true"></div>`;
    }
    default:
      return "";
  }
}

export function renderLayoutHtml(document: LayoutDocument, brand: ClientBrand | null): string {
  const body = document.root.map((n) => renderNode(n, brand)).join("\n");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/></head><body style="margin:0">${body}</body></html>`;
}

export function renderLayoutBodyFragment(document: LayoutDocument, brand: ClientBrand | null): string {
  return document.root.map((n) => renderNode(n, brand)).join("\n");
}
