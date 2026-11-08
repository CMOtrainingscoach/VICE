import OpenAI from "openai";
import { modelSupportsCustomTemperature, resolvePestelResearchModel } from "@/lib/openai/models";
import {
  emptyLayoutDocument,
  layoutDocumentSchema,
  type LayoutDocument,
  newNodeId,
} from "@/lib/website/editor-schema";
import type { ClientBrand } from "@/lib/brand/types";

function coerceAiLayout(raw: unknown): LayoutDocument {
  const base = emptyLayoutDocument();
  if (!raw || typeof raw !== "object") return base;
  const row = raw as Record<string, unknown>;
  const root = row.root ?? row.sections ?? row.nodes;
  const candidate = {
    version: 1,
    name: row.name ?? base.name,
    styleTokens: row.styleTokens ?? {},
    root: Array.isArray(root) ? root : base.root,
  };
  const parsed = layoutDocumentSchema.safeParse(candidate);
  if (parsed.success) return ensureNodeIds(parsed.data);
  return base;
}

function ensureNodeIds(doc: LayoutDocument): LayoutDocument {
  const walk = (nodes: LayoutDocument["root"]): LayoutDocument["root"] =>
    nodes.map((n) => ({
      ...n,
      id: n.id?.length ? n.id : newNodeId(),
      children: n.children?.length ? walk(n.children) : n.children,
    }));
  return { ...doc, root: walk(doc.root) };
}

export async function proposeWebsiteLayoutFromContext(input: {
  brand: ClientBrand | null;
  auditMarkdown: string;
  crawlPages: { title: string; urlPath: string }[];
  themeSummary: Record<string, unknown>;
  layoutName: string;
  cms: string;
}): Promise<LayoutDocument> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY ontbreekt.");

  const brandBlock = input.brand
    ? JSON.stringify({
        brandName: input.brand.brandName,
        tagline: input.brand.tagline,
        positioning: input.brand.positioning,
        voice: input.brand.voice,
        colors: input.brand.colors.slice(0, 8),
        typography: input.brand.typography,
        visualPrompt: input.brand.visual.stylePrompt,
      })
    : "{}";

  const crawlBlock = input.crawlPages
    .slice(0, 25)
    .map((p) => `- ${p.title || p.urlPath}`)
    .join("\n");

  const openai = new OpenAI({ apiKey });
  const model = resolvePestelResearchModel();

  const completion = await openai.chat.completions.create({
    model,
    ...(modelSupportsCustomTemperature(model) ? { temperature: 0.35 } : {}),
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content:
          "You are a senior web designer. Output a VICE layout JSON only. Node types: section, container, column, heading, text, image, button, spacer. Structure: section > container > column > widgets. Each node needs unique id string, type, props, children when structural. Use Dutch copy where appropriate. Align with brand voice.",
      },
      {
        role: "user",
        content: [
          `Design a "${input.layoutName}" homepage layout for CMS ${input.cms}.`,
          "Brand:",
          brandBlock.slice(0, 12_000),
          "Strategic audit excerpt:",
          input.auditMarkdown.slice(0, 18_000),
          "Existing site pages in memory:",
          crawlBlock || "(none)",
          "Blogger theme hints:",
          JSON.stringify(input.themeSummary).slice(0, 4000),
          'Return JSON: { "version": 1, "name", "styleTokens", "root": [ ... ] }. Include hero section, services/value, CTA. image src may be empty string.',
        ].join("\n\n"),
      },
    ],
  });

  const raw = completion.choices[0]?.message?.content?.trim() ?? "";
  if (!raw) throw new Error("AI gaf geen layout terug.");
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    json = JSON.parse(raw.slice(start, end + 1));
  }
  return coerceAiLayout(json);
}
