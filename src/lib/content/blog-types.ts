export type BlogMode = "new" | "rewrite";
export type BlogLength = "short" | "medium" | "long";
export type JobStatus = "idle" | "queued" | "running" | "ready" | "failed";
export type BlogCmsPublishStatus = "vice_only" | "draft" | "scheduled" | "live";
export type BlogPostLocation = { name: string; lat?: number; lng?: number };

export type BlogVisual = {
  id: string;
  storagePath: string;
  mimeType: string;
  width: number | null;
  height: number | null;
  prompt: string;
  styleSummary: string;
  altText: string;
  brandVersionNumber: number | null;
  basedOnTitle: string;
  createdAt: string;
  url: string | null;
};

export type BlogConcept = {
  id: string;
  tenantId: string;
  mode: BlogMode;
  language: string;
  lengthKey: BlogLength;
  sourceText: string;
  title: string;
  bodyHtml: string;
  bodyPlain: string;
  wordCount: number;
  brandId: string | null;
  brandVersionNumber: number | null;
  brandVoiceSnapshot: string;
  brandVisualSnapshot: {
    tags?: string[];
    do?: string;
    avoid?: string;
    stylePrompt?: string;
  };
  selectedVisualId: string | null;
  selectedVisual: BlogVisual | null;
  visuals: BlogVisual[];
  textJobStatus: JobStatus;
  textJobError: string;
  imageJobStatus: JobStatus;
  imageJobError: string;
  publishedUrl: string | null;
  publishedPostId: string | null;
  publishedAt: string | null;
  cmsProvider: "blogger" | "wordpress" | null;
  cmsPublishStatus: BlogCmsPublishStatus;
  scheduledPublishAt: string | null;
  postLocation: BlogPostLocation;
  textAiBaseline: { title?: string; bodyPlain?: string } | null;
  buyerPersonaId: string | null;
  brandCharacterId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type { ContentBuyerPersonaOption } from "@/lib/brand/buyer-persona-types";

export type BlogConceptSummary = {
  id: string;
  title: string | null;
  sourceText: string;
  updatedAt: string;
  wordCount: number;
  brandVersionNumber: number | null;
  publishedUrl: string | null;
  publishedPostId: string | null;
  publishedAt: string | null;
  cmsProvider: "blogger" | "wordpress" | null;
  cmsPublishStatus: BlogCmsPublishStatus;
  scheduledPublishAt: string | null;
};

export type BlogSourceMeeting = {
  id: string;
  title: string;
  subject: string;
  createdAt: string;
  hasSummary: boolean;
  transcriptChars: number;
};

export type BlogPendingDocument = {
  key: string;
  label: string;
  excerpt: string;
  mimeType: string;
};

export type BlogSourceInput = {
  kind: "meeting" | "document" | "keyword";
  meetingRecordingId?: string;
  label?: string;
  excerpt?: string;
  mimeType?: string;
};

export type BlogAiSource = {
  kind: string;
  label: string;
  text: string;
};

export type BrandVisualStyleOption = {
  id: string;
  name: string;
  tags: string[];
  do: string;
  avoid: string;
  stylePrompt: string;
};

export type BrandContext = {
  tenantName: string;
  brandName: string;
  versionNumber: number | null;
  approved: boolean;
  voice: string;
  hasVoice: boolean;
  hasVisual: boolean;
  visual: {
    tags: string[];
    do: string;
    avoid: string;
    stylePrompt: string;
  };
  styles: BrandVisualStyleOption[];
  colors: { name: string; hex: string; role: string }[];
  brandHref: string;
};

export const BLOG_MIGRATION =
  "Pas migratie 20260330134800 toe in de Supabase SQL-editor. CMS/interne links: 36427. Planning & locatie: 36428.";

export const LENGTH_LABELS: Record<BlogLength, string> = {
  short: "Kort",
  medium: "Gemiddeld",
  long: "Uitgebreid",
};
