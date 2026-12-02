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

const optionalCoercedString = (max: number) =>
  z.preprocess((value) => {
    if (value === null || value === undefined) return undefined;
    if (typeof value === "number" && Number.isFinite(value)) return String(Math.round(value));
    const text = String(value).trim();
    return text ? text.slice(0, max) : undefined;
  }, z.string().max(max).optional());

const typeStyleSchema = z.object({
  family: optionalCoercedString(120),
  weight: optionalCoercedString(20),
  size: optionalCoercedString(32),
  lineHeight: optionalCoercedString(32),
  mobileSize: optionalCoercedString(32),
  mobileLineHeight: optionalCoercedString(32),
  sample: optionalCoercedString(200),
});

const brandExtractSchema = z.object({
  brandName: optionalCoercedString(120),
  tagline: optionalCoercedString(300),
  positioning: optionalCoercedString(4000),
  voice: optionalCoercedString(4000),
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
        name: optionalCoercedString(80),
        hex: optionalCoercedString(12),
        role: optionalCoercedString(40),
      }),
    )
    .max(12)
    .optional(),
  visual: z
    .object({
      tags: z
        .preprocess((value) => {
          if (!Array.isArray(value)) return undefined;
          return value
            .map((item) => (item === null || item === undefined ? "" : String(item).trim()))
            .filter(Boolean)
            .slice(0, 12)
            .map((tag) => tag.slice(0, 60));
        }, z.array(z.string().max(60)).max(12).optional()),
      do: optionalCoercedString(2000),
      avoid: optionalCoercedString(2000),
      stylePrompt: optionalCoercedString(4000),
    })
    .optional(),
  promptTemplates: z
    .array(
      z.object({
        name: optionalCoercedString(80),
        subject: optionalCoercedString(200),
        use: optionalCoercedString(500),
        format: optionalCoercedString(200),
        camera: optionalCoercedString(200),
        light: optionalCoercedString(200),
        body: optionalCoercedString(2000),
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

const COLOR_ROLE_ALIASES: Record<string, (typeof COLOR_ROLES)[number]["value"]> = {
  primary: "primary",
  primair: "primary",
  hoofd: "primary",
  main: "primary",
  background: "background",
  achtergrond: "background",
  bg: "background",
  secondary: "secondary",
  secundair: "secondary",
  ondersteunend: "secondary",
  accent: "accent",
  text: "text",
  tekst: "text",
  support: "support",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function camelKey(key: string): string {
  return key.replace(/_([a-z])/g, (_, char: string) => char.toUpperCase());
}

function flattenText(value: unknown, max: number): string | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value === "string") {
    const text = value.trim();
    return text ? text.slice(0, max) : undefined;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value).slice(0, max);
  if (Array.isArray(value)) {
    const text = value.map((item) => flattenText(item, max) ?? "").filter(Boolean).join("\n").trim();
    return text ? text.slice(0, max) : undefined;
  }
  if (isRecord(value)) {
    const text = Object.entries(value)
      .map(([key, item]) => `${key}: ${flattenText(item, 400) ?? ""}`)
      .join("\n")
      .trim();
    return text ? text.slice(0, max) : undefined;
  }
  return undefined;
}

function extractHex(value: unknown): string {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  const hash = raw.match(/#[0-9A-Fa-f]{6}\b/);
  if (hash) return hash[0].toUpperCase();
  const bare = raw.match(/\b[0-9A-Fa-f]{6}\b/);
  if (bare) return `#${bare[0].toUpperCase()}`;
  const rgb = raw.match(/rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})/i);
  if (rgb) {
    const toHex = (part: string) => Math.min(255, parseInt(part, 10)).toString(16).padStart(2, "0");
    return `#${toHex(rgb[1])}${toHex(rgb[2])}${toHex(rgb[3])}`.toUpperCase();
  }
  return normalizeColorHex(raw);
}

function mapColorRole(value: unknown): string {
  const key = String(value ?? "primary")
    .trim()
    .toLowerCase();
  if (COLOR_ROLE_ALIASES[key]) return COLOR_ROLE_ALIASES[key];
  return (VALID_ROLES as Set<string>).has(key) ? key : "primary";
}

function splitTypeMetrics(value: unknown): { size?: string; lineHeight?: string } {
  const text = String(value ?? "").trim();
  if (!text) return {};
  const pair = text.match(/(\d{1,3})\s*\/\s*(\d{1,3})/);
  if (pair) return { size: pair[1], lineHeight: pair[2] };
  const number = text.match(/\d{1,3}/);
  return number ? { size: number[0] } : {};
}

function coerceTypeStyle(raw: unknown): Record<string, unknown> | undefined {
  if (!isRecord(raw)) return undefined;
  const metrics = splitTypeMetrics(raw.size ?? raw.fontSize ?? raw.desktop);
  const mobileMetrics = splitTypeMetrics(raw.mobileSize ?? raw.mobile);
  const family =
    flattenText(raw.family ?? raw.fontFamily ?? raw.font, 120) ??
    flattenText(raw.name, 120);
  const out: Record<string, unknown> = {
    family,
    weight: flattenText(raw.weight ?? raw.fontWeight, 20),
    size: metrics.size ?? flattenText(raw.size, 32),
    lineHeight: metrics.lineHeight ?? flattenText(raw.lineHeight, 32),
    mobileSize: mobileMetrics.size ?? flattenText(raw.mobileSize, 32),
    mobileLineHeight: mobileMetrics.lineHeight ?? flattenText(raw.mobileLineHeight, 32),
    sample: flattenText(raw.sample ?? raw.example, 200),
  };
  return Object.values(out).some(Boolean) ? out : undefined;
}

function coerceTypography(raw: unknown): Record<string, unknown> | undefined {
  if (!isRecord(raw)) return undefined;
  const out: Record<string, unknown> = {};
  for (const role of TYPE_ROLES) {
    const style = coerceTypeStyle(raw[role]);
    if (style) out[role] = style;
  }
  return Object.keys(out).length ? out : undefined;
}

function coerceColors(raw: unknown): { name: string; hex: string; role: string }[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const colors = raw
    .filter(isRecord)
    .map((row, index) => {
      const hex = extractHex(row.hex ?? row.color ?? row.value);
      if (!hex) return null;
      const name = flattenText(row.name ?? row.label, 80) ?? `Kleur ${index + 1}`;
      return { name, hex, role: mapColorRole(row.role ?? row.type) };
    })
    .filter((row): row is { name: string; hex: string; role: string } => row !== null)
    .slice(0, 12);
  return colors.length ? colors : undefined;
}

function coercePromptTemplates(raw: unknown): Record<string, unknown>[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const templates = raw
    .filter(isRecord)
    .map((row, index) => ({
      name: flattenText(row.name, 80) ?? `Prompt ${index + 1}`,
      subject: flattenText(row.subject, 200),
      use: flattenText(row.use ?? row.purpose, 500),
      format: flattenText(row.format, 200),
      camera: flattenText(row.camera, 200),
      light: flattenText(row.light ?? row.lighting, 200),
      body: flattenText(row.body ?? row.prompt, 2000),
    }))
    .slice(0, 6);
  return templates.length ? templates : undefined;
}

function coerceVisual(raw: unknown): Record<string, unknown> | undefined {
  if (!isRecord(raw)) return undefined;
  const tagsRaw = raw.tags ?? raw.keywords;
  const tags = Array.isArray(tagsRaw)
    ? tagsRaw.map((tag) => String(tag).trim()).filter(Boolean).slice(0, 12)
    : undefined;
  const out: Record<string, unknown> = {
    tags,
    do: flattenText(raw.do ?? raw.dos, 2000),
    avoid: flattenText(raw.avoid ?? raw.dont ?? raw.donts, 2000),
    stylePrompt: flattenText(raw.stylePrompt ?? raw.style ?? raw.imageStyle, 4000),
  };
  return Object.values(out).some(Boolean) ? out : undefined;
}

/** Normaliseer veelvoorkomende AI-varianten (nested object, snake_case, rgb-kleuren, …). */
export function coerceBrandExtractPayload(parsed: unknown): unknown {
  if (!isRecord(parsed)) return parsed;
  const nested =
    parsed.brandKit ??
    parsed.brand_kit ??
    parsed.brand ??
    parsed.data ??
    parsed.result ??
    parsed.extraction ??
    parsed;
  const root = isRecord(nested) ? nested : parsed;
  const flat: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(root)) {
    flat[camelKey(key)] = value;
  }
  return {
    brandName: flattenText(flat.brandName ?? flat.name, 120),
    tagline: flattenText(flat.tagline ?? flat.slogan, 300),
    positioning: flattenText(flat.positioning ?? flat.position ?? flat.valueProposition, 4000),
    voice: flattenText(flat.voice ?? flat.toneOfVoice ?? flat.tone, 4000),
    typography: coerceTypography(flat.typography ?? flat.fonts ?? flat.type),
    colors: coerceColors(flat.colors ?? flat.colours ?? flat.palette),
    visual: coerceVisual(flat.visual ?? flat.imagery ?? flat.imageStyle),
    promptTemplates: coercePromptTemplates(flat.promptTemplates ?? flat.prompts),
  };
}

function formatZodError(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "ongeldige structuur";
  const path = issue.path.length ? issue.path.join(".") : "root";
  return `${path}: ${issue.message}`;
}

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
  const coerced = coerceBrandExtractPayload(parsed);
  const validated = brandExtractSchema.safeParse(coerced);
  if (!validated.success) {
    throw new Error(`Brand-import kon niet verwerkt worden (${formatZodError(validated.error)}).`);
  }
  const data = validated.data;
  if (data.colors?.length) {
    data.colors = data.colors
      .map((color) => {
        const hex = extractHex(color.hex);
        if (!hex) return null;
        return {
          name: color.name?.trim() || mapColorRole(color.role),
          hex,
          role: mapColorRole(color.role),
        };
      })
      .filter((color): color is NonNullable<typeof color> => color !== null);
  }
  if (data.promptTemplates?.length) {
    data.promptTemplates = data.promptTemplates.filter((template) => Boolean(template.name?.trim()));
  }
  return data;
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
        const hex = extractHex(c.hex);
        if (!hex) return null;
        const role = mapColorRole(c.role);
        return {
          id: randomBytes(8).toString("hex"),
          name: c.name?.trim() || role,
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