import type { BlogPostLocation } from "@/lib/content/blog-types";
import type { BloggerPostLocation } from "@/lib/integrations/blogger";

export function parseBlogPostLocation(raw: unknown): BlogPostLocation {
  if (!raw || typeof raw !== "object") return { name: "" };
  const row = raw as Record<string, unknown>;
  const name = String(row.name ?? "").trim();
  const lat = Number(row.lat);
  const lng = Number(row.lng);
  return {
    name,
    ...(Number.isFinite(lat) ? { lat } : {}),
    ...(Number.isFinite(lng) ? { lng } : {}),
  };
}

export function parseBlogCmsPublishStatus(raw: unknown): import("@/lib/content/blog-types").BlogCmsPublishStatus {
  if (raw === "draft" || raw === "scheduled" || raw === "live") return raw;
  return "vice_only";
}

export function resolveBlogPostLocation(
  conceptLocation: BlogPostLocation,
  tenantDefault: BloggerPostLocation | null,
  override?: BloggerPostLocation | null,
): BloggerPostLocation | null {
  const pick = override?.name?.trim()
    ? override
    : conceptLocation.name?.trim()
      ? conceptLocation
      : tenantDefault;
  if (!pick?.name?.trim()) return null;
  return {
    name: pick.name.trim(),
    ...(typeof pick.lat === "number" ? { lat: pick.lat } : {}),
    ...(typeof pick.lng === "number" ? { lng: pick.lng } : {}),
  };
}