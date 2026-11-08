import type { ClientBrand } from "@/lib/brand/types";

export function colorByRole(brand: ClientBrand | null, role: string): string {
  if (!brand) return "#333333";
  const match = brand.colors.find((c) => c.role === role || c.id === role);
  if (match?.hex) return match.hex;
  return brand.colors[0]?.hex ?? "#333333";
}

export function fontFamily(brand: ClientBrand | null, role: "h1" | "body"): string {
  const typo = brand?.typography?.[role];
  return typo?.family ? `${typo.family}, sans-serif` : "system-ui, sans-serif";
}
