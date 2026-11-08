"use client";

import { useMemo } from "react";
import { renderLayoutBodyFragment } from "@/lib/website/layout-renderer";
import type { LayoutDocument } from "@/lib/website/editor-schema";
import type { ClientBrand } from "@/lib/brand/types";

export function WebsiteLayoutPreview({
  document,
  brand,
}: {
  document: LayoutDocument;
  brand: ClientBrand | null;
}) {
  const html = useMemo(() => renderLayoutBodyFragment(document, brand), [document, brand]);
  return (
    <div
      className="prose prose-sm max-w-none rounded-md border border-vice-border bg-white p-4 text-gray-900 dark:bg-vice-bg dark:text-vice-text dark:prose-invert"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
