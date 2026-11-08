import type { LayoutDocument } from "@/lib/website/editor-schema";
import { renderLayoutBodyFragment } from "@/lib/website/layout-renderer";
import type { ClientBrand } from "@/lib/brand/types";

/** Simplified Avada/Fusion export: HTML block + metadata for manual paste (beta). */
export function exportAvadaPayload(document: LayoutDocument, brand: ClientBrand | null): string {
  const html = renderLayoutBodyFragment(document, brand);
  const payload = {
    generator: "VICE-website-editor",
    version: 1,
    note: "Importeer dit HTML-blok in een Fusion Code Block of Avada Custom Content.",
    fusion_shortcode: `[fusion_code]${html.replace(/\[/g, "&#91;")}[/fusion_code]`,
    html,
  };
  return JSON.stringify(payload, null, 2);
}
