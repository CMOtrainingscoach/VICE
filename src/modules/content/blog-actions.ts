"use server";

import { revalidatePath } from "next/cache";
import { requirePlatformAdminMfa, requireSession } from "@/lib/auth/session";
import {
  countWords,
  generateBlogImage,
  generateBlogText,
  htmlToPlain,
  hydrateInlineVisualUrls,
  normalizeBlogDocument,
} from "@/lib/content/blog-ai";
import {
  blogSnapshotFromParts,
  fetchContentLearningPromptBlock,
  parseBaselineFromRow,
  recordContentLearningIfNeeded,
} from "@/lib/content/content-learning";
import {
  assertBuyerPersonaForGeneration,
  fetchAudiencePromptBlockForTenant,
} from "@/modules/content/audience-actions";
import { extractBlogSourceText } from "@/lib/content/blog-source-extract";
import {
  BLOG_MIGRATION,
  type BlogAiSource,
  type BlogConcept,
  type BlogConceptSummary,
  type BlogLength,
  type BlogMode,
  type BlogPendingDocument,
  type BlogSourceInput,
  type BlogSourceMeeting,
  type BlogVisual,
  type BrandContext,
  type JobStatus,
} from "@/lib/content/blog-types";
import {
  loadBrandCharacterNanoBundleAction,
  type BrandCharacterNanoBundle,
} from "@/modules/brand/character-actions";
import {
  blogTargetFromConcept,
  blogTargetFromCrawlPage,
  insertBlogInternalLinksWithAi,
  mergeBlogInternalLinkTargets,
  type BlogInternalLinkTarget,
} from "@/lib/content/blog-internal-links";
import { parseBlogCmsPublishStatus, parseBlogPostLocation } from "@/lib/content/blog-location";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { pushBlogConceptToCms } from "@/modules/content/blog-cms-sync";

export type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };

const MISSING = /list_blog_concepts|get_blog_concept|create_blog_concept|save_blog_concept|delete_blog_concept|delete_blog_visual|add_blog_|list_blog_source|replace_blog_concept_sources|resolve_blog_concept_source|schema cache|does not exist|Could not find the function/i;

function migration(message: string): string {
  return MISSING.test(message) ? BLOG_MIGRATION : message;
}

async function authed() {
  const session = await requireSession();
  await requirePlatformAdminMfa(session);
  return createClient();
}

export async function loadBlogBrandContextAction(tenantId: string): Promise<ActionResult<BrandContext>> {
  const supabase = await authed();
  const brand = await supabase.schema("app").rpc("get_client_brand", { p_tenant_id: tenantId });
  if (brand.error) {
    return {
      ok: false,
      error: /get_client_brand|schema cache|does not exist/i.test(brand.error.message)
        ? "Pas migratie 20260330134700 toe in de Supabase SQL-editor, na 20260330134600."
        : brand.error.message,
    };
  }
  const raw = brand.data as { tenantName?: string; brand?: Record<string, unknown> | null } | null;
  const row = raw?.brand && typeof raw.brand === "object" ? raw.brand : null;
  const voice = String(row?.voice ?? "").trim();
  const visualRaw = (row?.visual && typeof row.visual === "object" ? row.visual : {}) as Record<string, unknown>;
  const stylePrompt = String(visualRaw.stylePrompt ?? "").trim();
  const tags = Array.isArray(visualRaw.tags) ? visualRaw.tags.map(String).filter(Boolean) : [];
  const styles = Array.isArray(visualRaw.styles)
    ? visualRaw.styles
        .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
        .filter((item) => item.active !== false && String(item.stylePrompt ?? "").trim().length >= 20)
        .map((item, index) => ({
          id: String(item.id ?? `style-${index}`),
          name: String(item.name ?? `Stijl ${index + 1}`),
          tags: Array.isArray(item.tags) ? item.tags.map(String).filter(Boolean) : [],
          do: String(item.do ?? ""),
          avoid: String(item.avoid ?? ""),
          stylePrompt: String(item.stylePrompt ?? "").trim(),
        }))
    : [];
  if (styles.length === 0 && stylePrompt.length >= 20) {
    styles.push({
      id: "legacy-default",
      name: "Basisstijl",
      tags,
      do: String(visualRaw.do ?? ""),
      avoid: String(visualRaw.avoid ?? ""),
      stylePrompt,
    });
  }
  const colors = Array.isArray(row?.colors)
    ? row.colors
        .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
        .map((item) => ({
          name: String(item.name ?? ""),
          hex: String(item.hex ?? ""),
          role: String(item.role ?? ""),
        }))
    : [];

  return {
    ok: true,
    data: {
      tenantName: String(raw?.tenantName ?? ""),
      brandName: String(row?.brandName ?? raw?.tenantName ?? ""),
      versionNumber: row?.versionNumber != null ? Number(row.versionNumber) : null,
      approved: row?.status === "approved",
      voice,
      hasVoice: voice.length >= 20,
      hasVisual: styles.length > 0 || stylePrompt.length >= 20 || tags.length > 0,
      visual: {
        tags,
        do: String(visualRaw.do ?? ""),
        avoid: String(visualRaw.avoid ?? ""),
        stylePrompt,
      },
      styles,
      colors,
      brandHref: `/klanten/${tenantId}/strategie/brand?tab=prompts`,
    },
  };
}

export async function listBlogConceptsAction(tenantId: string): Promise<ActionResult<BlogConceptSummary[]>> {
  const supabase = await authed();
  const listed = await supabase.schema("app").rpc("list_blog_concepts", { p_tenant_id: tenantId });
  if (listed.error) return { ok: false, error: migration(listed.error.message) };
  const rows = Array.isArray(listed.data) ? listed.data : [];
  return {
    ok: true,
    data: rows.map((item) => {
      const row = item as Record<string, unknown>;
      return {
        id: String(row.id),
        title: row.title ? String(row.title) : null,
        sourceText: String(row.sourceText ?? ""),
        updatedAt: String(row.updatedAt ?? ""),
        wordCount: Number(row.wordCount) || 0,
        brandVersionNumber: row.brandVersionNumber != null ? Number(row.brandVersionNumber) : null,
        publishedUrl: row.publishedUrl ? String(row.publishedUrl) : null,
        publishedPostId: row.publishedPostId ? String(row.publishedPostId) : null,
        publishedAt: row.publishedAt ? String(row.publishedAt) : null,
        cmsProvider:
          row.cmsProvider === "blogger" || row.cmsProvider === "wordpress" ? row.cmsProvider : null,
        cmsPublishStatus: parseBlogCmsPublishStatus(row.cmsPublishStatus),
        scheduledPublishAt: row.scheduledPublishAt ? String(row.scheduledPublishAt) : null,
      };
    }),
  };
}

export async function loadBlogConceptAction(conceptId: string): Promise<ActionResult<BlogConcept>> {
  const supabase = await authed();
  const loaded = await supabase.schema("app").rpc("get_blog_concept", { p_concept_id: conceptId });
  if (loaded.error || !loaded.data) return { ok: false, error: migration(loaded.error?.message ?? "Concept laden mislukt") };
  const mapped = await mapConcept(loaded.data);
  if (!mapped) return { ok: false, error: "Concept laden mislukt" };
  return { ok: true, data: mapped };
}

export async function listBlogSourceMeetingsAction(
  tenantId: string,
): Promise<ActionResult<BlogSourceMeeting[]>> {
  const supabase = await authed();
  const listed = await supabase.schema("app").rpc("list_blog_source_meetings", {
    p_tenant_id: tenantId,
  });
  if (listed.error) return { ok: false, error: migration(listed.error.message) };
  const rows = Array.isArray(listed.data) ? listed.data : [];
  return {
    ok: true,
    data: rows
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
      .map((item) => ({
        id: String(item.id ?? ""),
        title: String(item.title ?? "Meeting"),
        subject: String(item.subject ?? ""),
        createdAt: String(item.createdAt ?? ""),
        hasSummary: Boolean(item.hasSummary),
        transcriptChars: Number(item.transcriptChars) || 0,
      }))
      .filter((item) => item.id),
  };
}

export async function extractBlogSourceDocumentAction(
  formData: FormData,
): Promise<ActionResult<BlogPendingDocument>> {
  await authed();
  const file = formData.get("file");
  if (!(file instanceof File)) return { ok: false, error: "Geen bestand gekozen." };
  if (file.size > 8 * 1024 * 1024) return { ok: false, error: "Bestand is groter dan 8 MB." };

  try {
    const extracted = await extractBlogSourceText({
      bytes: await file.arrayBuffer(),
      fileName: file.name,
      mimeType: file.type,
    });
    return {
      ok: true,
      data: {
        key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        label: extracted.label,
        excerpt: extracted.excerpt,
        mimeType: extracted.mimeType,
      },
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Document lezen mislukt" };
  }
}

export async function createBlogConceptAction(input: {
  tenantId: string;
  mode: BlogMode;
  language: string;
  lengthKey: BlogLength;
  sourceText: string;
  sources?: BlogSourceInput[];
}): Promise<ActionResult<BlogConcept>> {
  const text = input.sourceText.trim();
  if (text.length < 8) return { ok: false, error: "Beschrijf eerst een onderwerp of plak tekst." };

  const brand = await loadBlogBrandContextAction(input.tenantId);
  if (!brand.ok || !brand.data) return { ok: false, error: brand.ok ? "Merkcontext ontbreekt." : brand.error };

  const supabase = await authed();
  const brandRow = await supabase.schema("app").rpc("get_client_brand", { p_tenant_id: input.tenantId });
  const brandData = (brandRow.data as { brand?: { id?: string; versionNumber?: number } | null } | null)?.brand ?? null;

  const created = await supabase.schema("app").rpc("create_blog_concept", {
    p_tenant_id: input.tenantId,
    p_mode: input.mode,
    p_language: input.language,
    p_length_key: input.lengthKey,
    p_source_text: text,
    p_brand_id: brandData?.id ?? null,
    p_brand_version_number: brandData?.versionNumber ?? brand.data.versionNumber,
    p_brand_voice_snapshot: brand.data.voice,
    p_brand_visual_snapshot: brand.data.visual,
  });
  if (created.error || !created.data) return { ok: false, error: migration(created.error?.message ?? "Concept aanmaken mislukt") };
  const mapped = await mapConcept(created.data);
  if (!mapped) return { ok: false, error: "Concept aanmaken mislukt" };

  if (input.sources && input.sources.length > 0) {
    const savedSources = await supabase.schema("app").rpc("replace_blog_concept_sources", {
      p_concept_id: mapped.id,
      p_sources: input.sources,
    });
    if (savedSources.error) {
      return { ok: false, error: migration(savedSources.error.message) };
    }
  }

  revalidateBlog(input.tenantId, mapped.id);
  return { ok: true, data: mapped };
}

export async function replaceBlogConceptSourcesAction(
  conceptId: string,
  sources: BlogSourceInput[],
): Promise<ActionResult> {
  const supabase = await authed();
  const saved = await supabase.schema("app").rpc("replace_blog_concept_sources", {
    p_concept_id: conceptId,
    p_sources: sources,
  });
  if (saved.error) return { ok: false, error: migration(saved.error.message) };
  return { ok: true };
}

async function loadResolvedBlogSources(conceptId: string): Promise<BlogAiSource[]> {
  const supabase = await authed();
  const resolved = await supabase.schema("app").rpc("resolve_blog_concept_source_texts", {
    p_concept_id: conceptId,
  });
  if (resolved.error || !Array.isArray(resolved.data)) return [];
  return resolved.data
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    .map((item) => ({
      kind: String(item.kind ?? ""),
      label: String(item.label ?? ""),
      text: String(item.text ?? "").trim(),
    }))
    .filter((item) => item.text.length > 0)
    .slice(0, 8);
}

export async function saveBlogConceptAction(
  conceptId: string,
  expectedUpdatedAt: string,
  patch: Record<string, unknown>,
  options?: { quiet?: boolean },
): Promise<ActionResult<BlogConcept>> {
  const quiet = Boolean(options?.quiet);
  const supabase = await authed();
  if (typeof patch.bodyHtml === "string") {
    const titleHint = typeof patch.title === "string" ? patch.title : "";
    const normalized = normalizeBlogDocument(titleHint, patch.bodyHtml);
    const plain = htmlToPlain(normalized.bodyHtml);
    patch = {
      ...patch,
      title: normalized.title,
      bodyHtml: normalized.bodyHtml,
      bodyPlain: plain,
      wordCount: countWords(plain),
    };
  }
  const saved = await supabase.schema("app").rpc("save_blog_concept", {
    p_concept_id: conceptId,
    p_expected: expectedUpdatedAt,
    p_patch: patch,
  });
  if (saved.error || !saved.data) return { ok: false, error: migration(saved.error?.message ?? "Opslaan mislukt") };
  const mapped = await mapConcept(saved.data);
  if (!mapped) return { ok: false, error: "Opslaan mislukt" };
  // Revisies alleen bij expliciete opslag — niet bij elke autosave-keystroke.
  if (!quiet && (patch.bodyHtml != null || patch.title != null)) {
    await supabase.schema("app").rpc("add_blog_revision", {
      p_concept_id: conceptId,
      p_kind: "manual",
      p_title: mapped.title,
      p_body_html: mapped.bodyHtml,
      p_body_plain: mapped.bodyPlain,
      p_instruction: "",
    });
  }
  if (!quiet && (patch.bodyHtml != null || patch.title != null)) {
    const baseline = parseBaselineFromRow("blog", mapped.textAiBaseline);
    await recordContentLearningIfNeeded({
      supabase,
      tenantId: mapped.tenantId,
      brandId: mapped.brandId,
      contentKind: "blog",
      conceptId: mapped.id,
      trigger: "save",
      baseline,
      final: blogSnapshotFromParts(mapped.title, mapped.bodyPlain),
      voiceSnippet: mapped.brandVoiceSnapshot,
    });
  }
  if (!quiet) revalidateBlog(mapped.tenantId, mapped.id);
  return { ok: true, data: mapped };
}

export async function generateBlogTextAction(conceptId: string): Promise<ActionResult<BlogConcept>> {
  const loaded = await loadBlogConceptAction(conceptId);
  if (!loaded.ok || !loaded.data) return loaded;
  const concept = loaded.data;
  if (!concept.brandVoiceSnapshot || concept.brandVoiceSnapshot.trim().length < 20) {
    return { ok: false, error: "Tone of voice ontbreekt. Vul die eerst aan bij Brand." };
  }
  const personaCheck = await assertBuyerPersonaForGeneration(concept.tenantId, concept.buyerPersonaId);
  if (!personaCheck.ok) return personaCheck;

  const supabase = await authed();
  await supabase.schema("app").rpc("save_blog_concept", {
    p_concept_id: conceptId,
    p_expected: concept.updatedAt,
    p_patch: { textJobStatus: "running", textJobError: "" },
  });

  try {
    const sources = await loadResolvedBlogSources(conceptId);
    const [contentLearnings, audienceContext] = await Promise.all([
      fetchContentLearningPromptBlock(supabase, concept.tenantId),
      fetchAudiencePromptBlockForTenant(concept.tenantId, concept.buyerPersonaId),
    ]);
    const generated = await generateBlogText({
      mode: concept.mode,
      sourceText: concept.sourceText,
      language: concept.language,
      lengthKey: concept.lengthKey,
      voice: concept.brandVoiceSnapshot,
      sources,
      contentLearnings,
      audienceContext,
    });
    const document = normalizeBlogDocument(generated.title, generated.bodyHtml);
    const plain = htmlToPlain(document.bodyHtml);
    const baseline = blogSnapshotFromParts(document.title, plain);
    const saved = await supabase.schema("app").rpc("save_blog_concept", {
      p_concept_id: conceptId,
      p_expected: null,
      p_patch: {
        title: document.title,
        bodyHtml: document.bodyHtml,
        bodyPlain: plain,
        wordCount: countWords(plain),
        textJobStatus: "ready",
        textJobError: "",
        textAiBaseline: baseline,
      },
    });
    if (saved.error || !saved.data) return { ok: false, error: migration(saved.error?.message ?? "Tekst opslaan mislukt") };
    await supabase.schema("app").rpc("add_blog_revision", {
      p_concept_id: conceptId,
      p_kind: "generate",
      p_title: document.title,
      p_body_html: document.bodyHtml,
      p_body_plain: plain,
      p_instruction: "",
    });
    const mapped = await mapConcept(saved.data);
    if (!mapped) return { ok: false, error: "Tekst genereren mislukt" };
    revalidateBlog(mapped.tenantId, mapped.id);
    return { ok: true, data: mapped };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Tekstgeneratie mislukt";
    await supabase.schema("app").rpc("save_blog_concept", {
      p_concept_id: conceptId,
      p_expected: null,
      p_patch: { textJobStatus: "failed", textJobError: message },
    });
    return { ok: false, error: message };
  }
}

export async function rewriteBlogTextAction(
  conceptId: string,
  instruction: string,
): Promise<ActionResult<{ proposal: { title: string; bodyHtml: string }; concept: BlogConcept }>> {
  const loaded = await loadBlogConceptAction(conceptId);
  if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.ok ? "Concept ontbreekt" : loaded.error };
  const concept = loaded.data;
  if (!concept.brandVoiceSnapshot || concept.brandVoiceSnapshot.trim().length < 20) {
    return { ok: false, error: "Tone of voice ontbreekt. Vul die eerst aan bij Brand." };
  }
  if (!instruction.trim()) return { ok: false, error: "Beschrijf wat je wilt aanpassen." };
  const personaCheck = await assertBuyerPersonaForGeneration(concept.tenantId, concept.buyerPersonaId);
  if (!personaCheck.ok) return personaCheck;

  try {
    const supabase = await authed();
    const [contentLearnings, audienceContext] = await Promise.all([
      fetchContentLearningPromptBlock(supabase, concept.tenantId),
      fetchAudiencePromptBlockForTenant(concept.tenantId, concept.buyerPersonaId),
    ]);
    const generated = await generateBlogText({
      mode: "rewrite",
      sourceText: concept.sourceText,
      language: concept.language,
      lengthKey: concept.lengthKey,
      voice: concept.brandVoiceSnapshot,
      instruction: instruction.trim(),
      currentTitle: concept.title,
      currentBodyHtml: concept.bodyHtml,
      contentLearnings,
      audienceContext,
    });
    const document = normalizeBlogDocument(generated.title, generated.bodyHtml);
    return {
      ok: true,
      data: {
        proposal: { title: document.title, bodyHtml: document.bodyHtml },
        concept,
      },
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Herschrijven mislukt" };
  }
}

export async function applyBlogRewriteAction(
  conceptId: string,
  expectedUpdatedAt: string,
  title: string,
  bodyHtml: string,
  instruction: string,
): Promise<ActionResult<BlogConcept>> {
  const document = normalizeBlogDocument(title, bodyHtml);
  const plain = htmlToPlain(document.bodyHtml);
  const supabase = await authed();
  const baseline = blogSnapshotFromParts(document.title, plain);
  const saved = await supabase.schema("app").rpc("save_blog_concept", {
    p_concept_id: conceptId,
    p_expected: expectedUpdatedAt,
    p_patch: {
      title: document.title,
      bodyHtml: document.bodyHtml,
      bodyPlain: plain,
      wordCount: countWords(plain),
      textJobStatus: "ready",
      textJobError: "",
      textAiBaseline: baseline,
    },
  });
  if (saved.error || !saved.data) return { ok: false, error: migration(saved.error?.message ?? "Voorstel toepassen mislukt") };
  await supabase.schema("app").rpc("add_blog_revision", {
    p_concept_id: conceptId,
    p_kind: "rewrite",
    p_title: document.title,
    p_body_html: document.bodyHtml,
    p_body_plain: plain,
    p_instruction: instruction,
  });
  const mapped = await mapConcept(saved.data);
  if (!mapped) return { ok: false, error: "Voorstel toepassen mislukt" };
  revalidateBlog(mapped.tenantId, mapped.id);
  return { ok: true, data: mapped };
}

export async function generateBlogVisualAction(
  conceptId: string,
  options?: { tweak?: string; styleId?: string; subject?: string; brandCharacterId?: string | null },
): Promise<ActionResult<BlogConcept>> {
  const loaded = await loadBlogConceptAction(conceptId);
  if (!loaded.ok || !loaded.data) return loaded;
  const concept = loaded.data;

  const brand = await loadBlogBrandContextAction(concept.tenantId);
  if (!brand.ok || !brand.data) return { ok: false, error: brand.ok ? "Merkcontext ontbreekt." : brand.error };
  if (!brand.data.hasVisual || brand.data.styles.length === 0) {
    return { ok: false, error: "Beeldstijl ontbreekt. Upload referentiebeelden of vul Brand → Beeldstijl aan." };
  }

  const selectedStyle =
    brand.data.styles.find((style) => style.id === options?.styleId) ??
    brand.data.styles[0];

  const characterId = options?.brandCharacterId ?? concept.brandCharacterId;
  let characterBundle: BrandCharacterNanoBundle | undefined;
  if (characterId) {
    const bundle = await loadBrandCharacterNanoBundleAction(concept.tenantId, characterId);
    if (!bundle.ok || !bundle.data) {
      return { ok: false, error: bundle.ok ? "Personage kon niet worden geladen." : bundle.error };
    }
    characterBundle = bundle.data;
  }

  const supabase = await authed();
  await supabase.schema("app").rpc("save_blog_concept", {
    p_concept_id: conceptId,
    p_expected: concept.updatedAt,
    p_patch: {
      imageJobStatus: "running",
      imageJobError: "",
      ...(options?.brandCharacterId !== undefined ? { brandCharacterId: options.brandCharacterId || null } : {}),
    },
  });

  try {
    const summary = concept.bodyPlain || concept.sourceText;
    const image = await generateBlogImage({
      title: concept.title || concept.sourceText.slice(0, 120),
      summary,
      stylePrompt: selectedStyle.stylePrompt,
      tags: selectedStyle.tags,
      doText: selectedStyle.do,
      avoidText: selectedStyle.avoid,
      colors: brand.data.colors,
      brandName: brand.data.brandName || brand.data.tenantName,
      styleName: selectedStyle.name,
      subject: options?.subject,
      tweak: options?.tweak,
      characterLockPrompt: characterBundle?.lockPrompt,
      characterName: characterBundle?.name,
      characterReferences: characterBundle?.references,
    });

    const ext = image.mime.includes("jpeg") ? "jpg" : image.mime.includes("webp") ? "webp" : "png";
    const path = `${concept.tenantId}/blog/${conceptId}/${crypto.randomUUID()}.${ext}`;
    const admin = createAdminClient();
    const uploaded = await admin.storage.from("content-assets").upload(path, image.bytes, {
      contentType: image.mime,
      upsert: false,
    });
    if (uploaded.error) {
      throw new Error(/bucket|mime/i.test(uploaded.error.message) ? BLOG_MIGRATION : uploaded.error.message);
    }

    const alt = concept.title
      ? `Illustratief beeld bij: ${concept.title}`
      : "Illustratief blogbeeld in de merkbeeldstijl";

    const added = await supabase.schema("app").rpc("add_blog_visual", {
      p_concept_id: conceptId,
      p_path: path,
      p_mime: image.mime,
      p_width: 1536,
      p_height: 1024,
      p_prompt: image.prompt,
      p_style_summary: image.styleSummary,
      p_alt_text: alt,
      p_brand_version_number: concept.brandVersionNumber,
      p_based_on_title: concept.title,
      p_select: true,
    });
    if (added.error || !added.data) throw new Error(migration(added.error?.message ?? "Visual opslaan mislukt"));
    const mapped = await mapConcept(added.data);
    if (!mapped) throw new Error("Visual opslaan mislukt");
    revalidateBlog(mapped.tenantId, mapped.id);
    return { ok: true, data: mapped };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Beeldgeneratie mislukt";
    await supabase.schema("app").rpc("save_blog_concept", {
      p_concept_id: conceptId,
      p_expected: null,
      p_patch: { imageJobStatus: "failed", imageJobError: message },
    });
    return { ok: false, error: message };
  }
}

export async function uploadBlogVisualAction(
  conceptId: string,
  formData: FormData,
): Promise<ActionResult<BlogConcept>> {
  const loaded = await loadBlogConceptAction(conceptId);
  if (!loaded.ok || !loaded.data) return loaded;
  const concept = loaded.data;

  const file = formData.get("file");
  if (!(file instanceof File)) return { ok: false, error: "Geen bestand gekozen." };
  if (file.size > 12 * 1024 * 1024) return { ok: false, error: "Bestand is groter dan 12 MB." };
  const mime = file.type || "image/jpeg";
  if (!/^image\/(png|jpeg|webp)$/.test(mime)) {
    return { ok: false, error: "Alleen PNG, JPEG of WebP." };
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const ext = mime.includes("jpeg") ? "jpg" : mime.includes("webp") ? "webp" : "png";
  const path = `${concept.tenantId}/blog/${conceptId}/${crypto.randomUUID()}.${ext}`;
  const admin = createAdminClient();
  const uploaded = await admin.storage.from("content-assets").upload(path, bytes, {
    contentType: mime,
    upsert: false,
  });
  if (uploaded.error) {
    return { ok: false, error: /bucket|mime/i.test(uploaded.error.message) ? BLOG_MIGRATION : uploaded.error.message };
  }

  const supabase = await authed();
  const added = await supabase.schema("app").rpc("add_blog_visual", {
    p_concept_id: conceptId,
    p_path: path,
    p_mime: mime,
    p_width: null,
    p_height: null,
    p_prompt: "",
    p_style_summary: "Beeldmateriaal",
    p_alt_text: file.name.replace(/\.[^.]+$/, "").slice(0, 120) || "Beeldmateriaal",
    p_brand_version_number: concept.brandVersionNumber,
    p_based_on_title: concept.title,
    p_select: true,
  });
  if (added.error || !added.data) {
    return { ok: false, error: migration(added.error?.message ?? "Upload opslaan mislukt") };
  }
  const mapped = await mapConcept(added.data);
  if (!mapped) return { ok: false, error: "Upload opslaan mislukt" };
  revalidateBlog(mapped.tenantId, mapped.id);
  return { ok: true, data: mapped };
}

export async function selectBlogVisualAction(
  conceptId: string,
  expectedUpdatedAt: string,
  visualId: string,
): Promise<ActionResult<BlogConcept>> {
  return saveBlogConceptAction(conceptId, expectedUpdatedAt, { selectedVisualId: visualId });
}

export async function deleteBlogConceptAction(conceptId: string): Promise<ActionResult<{ tenantId: string }>> {
  const supabase = await authed();
  const deleted = await supabase.schema("app").rpc("delete_blog_concept", { p_concept_id: conceptId });
  if (deleted.error || !deleted.data) {
    return { ok: false, error: migration(deleted.error?.message ?? "Concept verwijderen mislukt") };
  }
  const row = deleted.data as { tenantId?: string; storagePaths?: unknown };
  const tenantId = String(row.tenantId ?? "");
  const paths = Array.isArray(row.storagePaths)
    ? row.storagePaths.map(String).filter(Boolean)
    : [];
  if (paths.length > 0) {
    try {
      const admin = createAdminClient();
      await admin.storage.from("content-assets").remove(paths);
    } catch {
      // DB-rij is weg; orphan storage wordt later opgeruimd.
    }
  }
  if (tenantId) revalidateBlog(tenantId, conceptId);
  return { ok: true, data: { tenantId } };
}

export async function updateBlogVisualAltAction(visualId: string, altText: string): Promise<ActionResult> {
  const supabase = await authed();
  const updated = await supabase.schema("app").rpc("update_blog_visual_alt", {
    p_visual_id: visualId,
    p_alt_text: altText,
  });
  if (updated.error) return { ok: false, error: migration(updated.error.message) };
  return { ok: true };
}

export async function deleteBlogVisualAction(visualId: string): Promise<ActionResult<BlogConcept>> {
  const supabase = await authed();
  const deleted = await supabase.schema("app").rpc("delete_blog_visual", { p_visual_id: visualId });
  if (deleted.error || !deleted.data) {
    return { ok: false, error: migration(deleted.error?.message ?? "Visual verwijderen mislukt") };
  }
  const row = deleted.data as { concept?: unknown; storagePath?: string; visualId?: string };
  if (row.storagePath) {
    try {
      const admin = createAdminClient();
      await admin.storage.from("content-assets").remove([String(row.storagePath)]);
    } catch {
      // DB-rij is weg; orphan storage wordt later opgeruimd.
    }
  }
  let mapped = await mapConcept(row.concept);
  if (!mapped) return { ok: false, error: "Visual verwijderen mislukt" };

  const cleanedBody = mapped.bodyHtml.replace(
    new RegExp(
      `<figure[^>]*data-visual-id=["']${visualId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["'][^>]*>[\\s\\S]*?<\\/figure>`,
      "gi",
    ),
    "",
  );
  if (cleanedBody !== mapped.bodyHtml) {
    const saved = await saveBlogConceptAction(mapped.id, mapped.updatedAt, {
      title: mapped.title,
      bodyHtml: cleanedBody,
    });
    if (saved.ok && saved.data) mapped = saved.data;
  }

  revalidateBlog(mapped.tenantId, mapped.id);
  return { ok: true, data: mapped };
}

function revalidateBlog(tenantId: string, conceptId?: string) {
  revalidatePath(`/klanten/${tenantId}/content`);
  revalidatePath(`/klanten/${tenantId}/content/blog`);
  if (conceptId) revalidatePath(`/klanten/${tenantId}/content/blog/${conceptId}`);
}

async function mapConcept(raw: unknown): Promise<BlogConcept | null> {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  if (!row.id) return null;
  const visuals = await Promise.all(
    (Array.isArray(row.visuals) ? row.visuals : []).map((item) => mapVisual(item)),
  );
  const selected = row.selectedVisual ? await mapVisual(row.selectedVisual) : null;
  const rawTitle = String(row.title ?? "");
  const rawBody = String(row.bodyHtml ?? "");
  const document = rawBody || rawTitle ? normalizeBlogDocument(rawTitle, rawBody || "<p></p>") : { title: "", bodyHtml: "" };
  const mappedVisuals = visuals.filter((item): item is BlogVisual => Boolean(item));
  const hydratedBody = document.bodyHtml
    ? hydrateInlineVisualUrls(document.bodyHtml, mappedVisuals)
    : rawBody;
  return {
    id: String(row.id),
    tenantId: String(row.tenantId ?? ""),
    mode: row.mode === "rewrite" ? "rewrite" : "new",
    language: String(row.language ?? "nl"),
    lengthKey: row.lengthKey === "short" || row.lengthKey === "long" ? row.lengthKey : "medium",
    sourceText: String(row.sourceText ?? ""),
    title: document.title || rawTitle,
    bodyHtml: hydratedBody,
    bodyPlain: String(row.bodyPlain ?? ""),
    wordCount: Number(row.wordCount) || 0,
    brandId: row.brandId ? String(row.brandId) : null,
    brandVersionNumber: row.brandVersionNumber != null ? Number(row.brandVersionNumber) : null,
    brandVoiceSnapshot: String(row.brandVoiceSnapshot ?? ""),
    brandVisualSnapshot: (row.brandVisualSnapshot && typeof row.brandVisualSnapshot === "object"
      ? row.brandVisualSnapshot
      : {}) as BlogConcept["brandVisualSnapshot"],
    selectedVisualId: row.selectedVisualId ? String(row.selectedVisualId) : null,
    selectedVisual: selected,
    visuals: mappedVisuals,
    textJobStatus: asJob(row.textJobStatus),
    textJobError: String(row.textJobError ?? ""),
    imageJobStatus: asJob(row.imageJobStatus),
    imageJobError: String(row.imageJobError ?? ""),
    publishedUrl: row.publishedUrl ? String(row.publishedUrl) : null,
    publishedPostId: row.publishedPostId ? String(row.publishedPostId) : null,
    publishedAt: row.publishedAt ? String(row.publishedAt) : null,
    cmsProvider:
      row.cmsProvider === "blogger" || row.cmsProvider === "wordpress" ? row.cmsProvider : null,
    cmsPublishStatus: parseBlogCmsPublishStatus(row.cmsPublishStatus),
    scheduledPublishAt: row.scheduledPublishAt ? String(row.scheduledPublishAt) : null,
    postLocation: parseBlogPostLocation(row.postLocation),
    textAiBaseline:
      row.textAiBaseline && typeof row.textAiBaseline === "object"
        ? (row.textAiBaseline as BlogConcept["textAiBaseline"])
        : null,
    buyerPersonaId: row.buyerPersonaId ? String(row.buyerPersonaId) : null,
    brandCharacterId: row.brandCharacterId ? String(row.brandCharacterId) : null,
    createdAt: String(row.createdAt ?? ""),
    updatedAt: String(row.updatedAt ?? ""),
  };
}

export async function applyBlogInternalLinksAction(
  conceptId: string,
  options?: { cmsSync?: "never" | "preserve"; refreshCmsMedia?: boolean },
): Promise<
  ActionResult<{
    concept: BlogConcept;
    linked: BlogInternalLinkTarget[];
    cmsUpdated: boolean;
    summary: string;
  }>
> {
  const loaded = await loadBlogConceptAction(conceptId);
  if (!loaded.ok || !loaded.data) {
    return { ok: false, error: loaded.ok ? "Concept ontbreekt" : loaded.error };
  }
  const concept = loaded.data;
  if (!concept.bodyHtml.trim()) {
    return { ok: false, error: "Genereer of schrijf eerst de artikeltekst." };
  }

  const supabase = await authed();
  const listed = await listBlogConceptsAction(concept.tenantId);
  if (!listed.ok) return { ok: false, error: listed.error };

  const fromConcepts: BlogInternalLinkTarget[] = [];
  for (const row of listed.data ?? []) {
    if (row.id === concept.id) continue;
    const target = blogTargetFromConcept({
      id: row.id,
      title: row.title,
      publishedUrl: row.publishedUrl,
      sourceText: row.sourceText,
    });
    if (target) fromConcepts.push(target);
  }

  const crawlRows = await supabase.schema("app").rpc("list_website_crawl_pages", {
    p_tenant_id: concept.tenantId,
    p_search: "",
    p_page_type: "blog",
    p_language: "",
    p_crawl_state: "",
    p_include_archived: false,
  });
  const fromCrawl: BlogInternalLinkTarget[] = [];
  if (!crawlRows.error && Array.isArray(crawlRows.data)) {
    for (const item of crawlRows.data) {
      if (!item || typeof item !== "object") continue;
      const page = item as Record<string, unknown>;
      const target = blogTargetFromCrawlPage({
        url: String(page.url ?? ""),
        title: String(page.title ?? ""),
        pageType: String(page.pageType ?? "blog"),
      });
      if (target) fromCrawl.push(target);
    }
  }

  const targets = mergeBlogInternalLinkTargets(fromConcepts, fromCrawl, concept.publishedUrl);
  if (targets.length < 2) {
    return {
      ok: false,
      error:
        "Te weinig andere blogartikelen met URL (minstens 2). Publiceer meer posts via VICE of voer een website-crawl uit.",
    };
  }

  try {
    const { bodyHtml, linked } = await insertBlogInternalLinksWithAi({
      title: concept.title,
      bodyHtml: concept.bodyHtml,
      language: concept.language,
      voice: concept.brandVoiceSnapshot,
      targets,
    });
    const document = normalizeBlogDocument(concept.title, bodyHtml);
    const plain = htmlToPlain(document.bodyHtml);
    const saved = await supabase.schema("app").rpc("save_blog_concept", {
      p_concept_id: conceptId,
      p_expected: concept.updatedAt,
      p_patch: {
        title: document.title,
        bodyHtml: document.bodyHtml,
        bodyPlain: plain,
        wordCount: countWords(plain),
        textJobStatus: "ready",
        textJobError: "",
      },
    });
    if (saved.error || !saved.data) {
      return { ok: false, error: migration(saved.error?.message ?? "Opslaan mislukt") };
    }
    await supabase.schema("app").rpc("add_blog_revision", {
      p_concept_id: conceptId,
      p_kind: "rewrite",
      p_title: document.title,
      p_body_html: document.bodyHtml,
      p_body_plain: plain,
      p_instruction: "Interne links toegevoegd",
    });

    let mapped = await mapConcept(saved.data);
    if (!mapped) return { ok: false, error: "Concept bijwerken mislukt" };

    let cmsUpdated = false;
    if (options?.cmsSync === "preserve" && mapped.publishedPostId) {
      await pushBlogConceptToCms(mapped.tenantId, mapped, {
        refreshMedia: options.refreshCmsMedia ?? false,
        preserveCmsState: true,
      });
      cmsUpdated = true;
    }

    revalidateBlog(mapped.tenantId, mapped.id);
    const summary = `Interne links toegevoegd naar ${linked.length} artikel(s): ${linked.map((l) => l.title).join(", ")}.${
      cmsUpdated ? " Live CMS-post bijgewerkt." : ""
    }`;
    return { ok: true, data: { concept: mapped, linked, cmsUpdated, summary } };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Interne links mislukt" };
  }
}

/** Interne links voor meerdere artikelen; standaard alleen VICE (geplande status blijft intact). */
export async function applyBlogInternalLinksBulkAction(
  tenantId: string,
  options?: { cmsSync?: "never" | "preserve"; onlyWithoutLinks?: boolean },
): Promise<
  ActionResult<{
    processed: number;
    skipped: number;
    failures: { conceptId: string; title: string; error: string }[];
  }>
> {
  const listed = await listBlogConceptsAction(tenantId);
  if (!listed.ok) return { ok: false, error: listed.error };
  const cmsSync = options?.cmsSync ?? "never";
  let processed = 0;
  let skipped = 0;
  const failures: { conceptId: string; title: string; error: string }[] = [];

  for (const row of listed.data ?? []) {
    const detail = await loadBlogConceptAction(row.id);
    if (!detail.ok || !detail.data?.bodyHtml.trim()) {
      skipped += 1;
      continue;
    }
    if (options?.onlyWithoutLinks && detail.data.bodyHtml.includes('href="http')) {
      skipped += 1;
      continue;
    }
    const result = await applyBlogInternalLinksAction(row.id, {
      cmsSync:
        cmsSync === "preserve" && detail.data.publishedPostId ? "preserve" : "never",
    });
    if (!result.ok) {
      failures.push({
        conceptId: row.id,
        title: row.title ?? "Naamloos",
        error: result.error,
      });
      continue;
    }
    processed += 1;
  }

  return { ok: true, data: { processed, skipped, failures } };
}

export async function captureBlogContentLearningOnPublish(
  supabase: Awaited<ReturnType<typeof authed>>,
  concept: BlogConcept,
): Promise<void> {
  const baseline = parseBaselineFromRow("blog", concept.textAiBaseline);
  await recordContentLearningIfNeeded({
    supabase,
    tenantId: concept.tenantId,
    brandId: concept.brandId,
    contentKind: "blog",
    conceptId: concept.id,
    trigger: "publish",
    baseline,
    final: blogSnapshotFromParts(concept.title, concept.bodyPlain),
    voiceSnippet: concept.brandVoiceSnapshot,
  });
}

async function mapVisual(raw: unknown): Promise<BlogVisual | null> {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  if (!row.id || !row.storagePath) return null;
  let url: string | null = null;
  try {
    const admin = createAdminClient();
    const signed = await admin.storage.from("content-assets").createSignedUrl(String(row.storagePath), 60 * 60);
    url = signed.data?.signedUrl ?? null;
  } catch {
    url = null;
  }
  return {
    id: String(row.id),
    storagePath: String(row.storagePath),
    mimeType: String(row.mimeType ?? "image/png"),
    width: row.width != null ? Number(row.width) : null,
    height: row.height != null ? Number(row.height) : null,
    prompt: String(row.prompt ?? ""),
    styleSummary: String(row.styleSummary ?? ""),
    altText: String(row.altText ?? ""),
    brandVersionNumber: row.brandVersionNumber != null ? Number(row.brandVersionNumber) : null,
    basedOnTitle: String(row.basedOnTitle ?? ""),
    createdAt: String(row.createdAt ?? ""),
    url,
  };
}

function asJob(value: unknown): JobStatus {
  if (value === "queued" || value === "running" || value === "ready" || value === "failed") return value;
  return "idle";
}
