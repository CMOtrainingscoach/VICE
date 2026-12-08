import type { BlogConcept } from "@/lib/content/blog-types";

export type BlogCmsProvider = "blogger" | "wordpress";

export function inferBlogCmsProvider(
  concept: Pick<BlogConcept, "publishedUrl" | "publishedPostId" | "cmsProvider">,
  wordpressSiteUrl: string | null,
): BlogCmsProvider | null {
  if (!concept.publishedPostId?.trim()) return null;
  if (concept.cmsProvider === "blogger" || concept.cmsProvider === "wordpress") {
    return concept.cmsProvider;
  }
  const url = (concept.publishedUrl ?? "").toLowerCase();
  if (url.includes("blogspot.") || url.includes(".blogger.")) return "blogger";
  if (wordpressSiteUrl) {
    const base = wordpressSiteUrl.replace(/\/$/, "").toLowerCase();
    if (url.startsWith(base)) return "wordpress";
  }
  return null;
}