import { randomBytes } from "node:crypto";
import OpenAI from "openai";
import { z } from "zod";
import {
  COLOR_ROLES,
  TYPE_ROLES,
  type BrandColor,
  type BrandPromptTemplate,
  type BrandVisual,
  type ClientBrand,
  type TypeRole,
  type TypeStyle,
} from "@/lib/brand/types";
import { modelSupportsCustomTemperature, resolveMeetingAnalysisModel } from "@/lib/openai/models";

const typeStyleSchema = z.object({
  family: z.string().max(120).optional(),
  weight: z.string().max(20).optional(),
  size: z.string().max(12).optional(),
  lineHeight: z.string().max(12).optional(),
  mobileSize: z.string().max(12).optional(),
  mobileLineHeight: z.string().max(12).optional(),
  sample: z.string().max(200).optional(),
});

const brandExtractSchema = z.object({
  brandName: z.string().max(120).optional(),
  tagline: z.string().max(300).optional(),
  positioning: z.string().max(4000).optional(),
  voice: z.string().max(4000).optional(),
  typography: z
    .object({
      h1: typeStyleSchema.optional(),
      h2: typeStyleSchema.optional(),
      h3: typeStyleSchema.optional(),
      body: typeStyleSchema.optional(),
    })
    .optional(),
  colors: z
    .array(
      z.object({
        name: z.string().max(80),
        hex: z.string().max(12),
        role: z.string().max(40),
      }),
    )
    .max(12)
    .optional(),
  visual: z
    .object({
      tags: z.array(z.string().max(60)).max(12).optional(),
      do: z.string().max(2000).optional(),
      avoid: z.string().max(2000).optional(),
      stylePrompt: z.string().max(4000).optional(),
    })
    .optional(),
  promptTemplates: z
    .array(
      z.object({
        name: z.string().max(80),
        subject: z.string().max(200).optional(),
        use: z.string().max(500).optional(),
        format: z.string().max(200).optional(),
        camera: z.string().max(200).optional(),
        light: z.string().max(200).optional(),
        body: z.string().max(2000).optional(),
      }),
    )
    .max(6)
    .optional(),
});

export type BrandFromAuditExtraction = z.infer<typeof brandExtractSchema>;

function trimMarkdown(markdown: string, maxChars = 90_000): string {
  const trimmed = markdown.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `${trimmed.slice(0, maxChars)}\n\n[… document ingekort …]`;
}

const VALID_ROLES = new Set(COLOR_ROLES.map((r) => r.value));

export async function extractBrandFromAuditMarkdown(input: {
  tenantName: string;
  markdown: string;
}): Promise<BrandFromAuditExtraction> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY ontbreekt. Vraag een beheerder om de configuratie.");

  const model = resolveMeetingAnalysisModel();
  const openai = new OpenAI({ apiKey });
  const text = trimMarkdown(input.markdown);

  const completion = await openai.chat.completions.create({
    model,
    ...(modelSupportsCustomTemperature(model) ? { temperature: 0.3 } : {}),
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content: [
          "Je bent merkstrateeg voor VICE. Lees het strategische audit-markdown en extraheer brandkit-velden.",
          "Regels:",
          "- Alleen wat in het document staat of logisch direct daaruit volgt; geen verzinsels.",
          "- voice = tone of voice (toon, do's, don'ts) in het Nederlands.",
          "- positioning = merkpositionering / waardepropositie.",
          "- typography: Google-fontnamen indien genoemd; anders lege family. Geldige roles voor kleuren: primary, background, secondary, accent, text, support.",
          "- colors: hex met #; minstens primary + background als het document kleuren noemt.",
          "- visual.stylePrompt = Engelse beschrijving van beeldstijl voor AI-beeldgeneratie (alleen als document beeldrichlijnen heeft).",
          "- promptTemplates: optioneel, alleen als het document campagne-/fotoprompts beschrijft.",
          "Antwoord als JSON met camelCase keys: brandName, tagline, positioning, voice, typography {h1,h2,h3,body}, colors[], visual {}, promptTemplates[].",
        ].join("\n"),
      },
      {
        role: "user",
        content: `Klant: ${input.tenantName}\n\n---\n${text}`,
      },
    ],
  });

  const raw = completion.choices[0]?.message?.content;
  if (!raw) throw new Error("Geen brand-voorstel ontvangen.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("Antwoord was geen geldige JSON.");
  }
  const validated = brandExtractSchema.safeParse(parsed);
  if (!validated.success) throw new Error("Brand-JSON voldeed niet aan het verwachte schema.");
  return validated.data;
}

function mergeTypeStyle(role: TypeRole, base: TypeStyle, patch?: z.infer<typeof typeStyleSchema>): TypeStyle {
  if (!patch) return base;
  return {
    family: patch.family?.trim() || base.family,
    weight: patch.weight?.trim() || base.weight,
    size: patch.size?.trim() || base.size,
    lineHeight: patch.lineHeight?.trim() || base.lineHeight,
    mobileSize: patch.mobileSize?.trim() || base.mobileSize,
    mobileLineHeight: patch.mobileLineHeight?.trim() || base.mobileLineHeight,
    sample: patch.sample?.trim() || base.sample,
  };
}

function normalizeColorHex(hex: string): string {
  const cleaned = hex.trim().toUpperCase();
  if (/^#[0-9A-F]{6}$/.test(cleaned)) return cleaned;
  if (/^[0-9A-F]{6}$/.test(cleaned)) return `#${cleaned}`;
  return "";
}

export function brandPatchFromExtraction(
  extracted: BrandFromAuditExtraction,
  current: ClientBrand,
  sourceNote: string,
): Record<string, unknown> {
  const typography = { ...current.typography };
  for (const role of TYPE_ROLES) {
    typography[role] = mergeTypeStyle(role, typography[role], extracted.typography?.[role]);
  }

  let colors: BrandColor[] = current.colors;
  if (extracted.colors?.length) {
    colors = extracted.colors
      .map((c) => {
        const hex = normalizeColorHex(c.hex);
        if (!hex) return null;
        const role = VALID_ROLES.has(c.role as (typeof COLOR_ROLES)[number]["value"])
          ? c.role
          : "primary";
        return {
          id: randomBytes(8).toString("hex"),
          name: c.name.trim() || role,
          hex,
          role,
        };
      })
      .filter(Boolean) as BrandColor[];
  }

  let visual: BrandVisual = { ...current.visual };
  if (extracted.visual) {
    visual = {
      ...visual,
      tags: extracted.visual.tags?.length ? extracted.visual.tags : visual.tags,
      do: extracted.visual.do?.trim() || visual.do,
      avoid: extracted.visual.avoid?.trim() || visual.avoid,
      stylePrompt: extracted.visual.stylePrompt?.trim() || visual.stylePrompt,
    };
  }

  let promptTemplates: BrandPromptTemplate[] = current.promptTemplates;
  if (extracted.promptTemplates?.length) {
    promptTemplates = extracted.promptTemplates.map((t, index) => ({
      id: randomBytes(8).toString("hex"),
      name: t.name || `Prompt ${index + 1}`,
      subject: t.subject?.trim() ?? "",
      use: t.use?.trim() ?? "",
      format: t.format?.trim() ?? "",
      camera: t.camera?.trim() ?? "",
      light: t.light?.trim() ?? "",
      body: t.body?.trim() ?? "",
    }));
  }

  const patch: Record<string, unknown> = {
    typography,
    colors,
    visual,
    promptTemplates,
    sourceNote: sourceNote || current.sourceNote,
  };

  if (extracted.brandName?.trim()) patch.brandName = extracted.brandName.trim();
  if (extracted.tagline?.trim()) patch.tagline = extracted.tagline.trim();
  if (extracted.positioning?.trim()) patch.positioning = extracted.positioning.trim();
  if (extracted.voice?.trim()) patch.voice = extracted.voice.trim();

  return patch;
}

export function summarizeBrandImport(extracted: BrandFromAuditExtraction): string {
  const parts: string[] = [];
  if (extracted.tagline) parts.push("tagline");
  if (extracted.positioning) parts.push("positionering");
  if (extracted.voice) parts.push("tone of voice");
  if (extracted.colors?.length) parts.push(`${extracted.colors.length} kleur(en)`);
  if (extracted.typography && Object.values(extracted.typography).some((t) => t?.family)) parts.push("typografie");
  if (extracted.visual?.stylePrompt) parts.push("beeldstijl");
  return parts.length ? `Ingevuld: ${parts.join(", ")}.` : "Weinig merkinfo in het document gevonden.";
}