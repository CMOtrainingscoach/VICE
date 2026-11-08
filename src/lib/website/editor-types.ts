export const WEBSITE_EDITOR_MIGRATION =
  "Pas migratie 20260330136426_website_editor.sql toe in de Supabase SQL-editor.";

export const WEBSITE_EDITOR_BUCKET = "website-editor";

export type WebsiteCms = "blogger" | "wordpress";
export type WebsiteWpBuilder = "avada" | "elementor";

export type WebsiteEditorSettings = {
  cms: WebsiteCms | null;
  wpBuilder: WebsiteWpBuilder | null;
  bloggerThemePath: string;
  bloggerThemeName: string;
  themeSummary: Record<string, unknown>;
  updatedAt: string | null;
};

export type WebsiteLayoutSummary = {
  id: string;
  name: string;
  slug: string;
  status: "draft" | "published";
  cms: WebsiteCms | null;
  wpBuilder: WebsiteWpBuilder | null;
  remoteRef: string;
  publishedAt: string | null;
  updatedAt: string;
  aiProposalAt: string | null;
};

export type WebsiteLayout = WebsiteLayoutSummary & {
  document: unknown;
};
