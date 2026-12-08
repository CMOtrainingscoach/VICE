import OpenAI from "openai";
import { z } from "zod";
import { modelSupportsCustomTemperature, resolveBlogTextModel } from "@/lib/openai/models";
import { normalizeBlogDocument } from "@/lib/content/blog-ai";

export type BlogInternalLinkTarget = {
  conceptId: string | null;
  title: string;
  url: string;
  excerpt: string;
  source: "vice" | "crawl";
};

const linkResultSchema = z.object({
  bodyHtml: z.string().min(1),
  linkedTitles: z.array(z.string().max(200)).max(5),
});

function excerptFromPlain(text: string, max = 220): string {
  const compact = text.replace(/\s+/g, " ").trim();
  if (compact.length <= max) return compact;
  return `${compact.slice(0, max - 1).trim()}…`;
}

export function mergeBlogInternalLinkTargets(
  fromConcepts: BlogInternalLinkTarget[],
  fromCrawl: BlogInternalLinkTarget[],
  currentUrl: string | null,
): BlogInternalLinkTarget[] {
  const seen = new Set<string>();
  const out: BlogInternalLinkTarget[] = [];
  const add = (item: BlogInternalLinkTarget) => {
    const url = item.url.trim();
    if (!url || !item.title.trim()) return;
    if (currentUrl && url === currentUrl) return;
    const key = url.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ ...item, url, title: item.title.trim() });
  };
  for (const item of fromConcepts) add(item);
  for (const item of fromCrawl) add(item);
  return out;
}

export async function insertBlogInternalLinksWithAi(input: {
  title: string;
  bodyHtml: string;
  language: string;
  voice: string;
  targets: BlogInternalLinkTarget[];
}): Promise<{ bodyHtml: string; linked: BlogInternalLinkTarget[] }> {
  const withUrl = input.targets.filter((t) => t.url.startsWith("http"));
  if (withUrl.length < 1) {
    throw new Error("Geen andere artikelen met een URL gevonden om naar te linken.");
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY ontbreekt. Vraag een beheerder om de configuratie.");

  const allowedUrls = new Set(withUrl.map((t) => t.url));
  const catalog = withUrl
    .slice(0, 40)
    .map((t) => `- Titel: ${t.title}\n  URL: ${t.url}\n  Samenvatting: ${t.excerpt || "—"}`)
    .join("\n");

  const openai = new OpenAI({ apiKey });
  const model = resolveBlogTextModel();
  const isDutch = input.language !== "en";

  const completion = await openai.chat.completions.create({
    model,
    ...(modelSupportsCustomTemperature(model) ? { temperature: 0.35 } : {}),
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content: [
          "Je bent SEO-redacteur voor VICE. Voeg interne links toe in bestaande blog-HTML.",
          "Regels:",
          "- Kies exact 2 of 3 artikelen uit de lijst die inhoudelijk het beste passen; nooit minder dan 2 als er minstens 2 kandidaten zijn.",
          "- Gebruik alleen URLs uit de lijst. Geen externe links toevoegen.",
          "- Verwijder bestaande interne links naar dezelfde doelen niet zonder reden; werk bij of vul aan tot 2–3 relevante interne links totaal.",
          "- Plaats links natuurlijk in lopende tekst (<p>), niet in titels (<h1>/<h2>/<h3>).",
          "- Ankertekst: beschrijvend Nederlands (of Engels als de taal en is), geen 'klik hier'.",
          "- Wijzig de titel in <h1> niet. Structuur en overige inhoud zo veel mogelijk behouden.",
          "- output bodyHtml: zelfde toegestane tags als input (h1, h2, h3, p, ul, ol, li, strong, em, a).",
          isDutch ? "Schrijf in het Nederlands (Belgische voorkeur)." : "Write in English.",
          input.voice.trim() ? `Tone of voice:\n${input.voice.trim().slice(0, 4000)}` : "",
          "Antwoord als JSON: { bodyHtml: string, linkedTitles: string[] }",
        ]
          .filter(Boolean)
          .join("\n"),
      },
      {
        role: "user",
        content: [
          `Huidig artikel: ${input.title}`,
          "",
          "Kandidaat-artikelen:",
          catalog,
          "",
          "Huidige bodyHtml:",
          input.bodyHtml.slice(0, 80_000),
        ].join("\n"),
      },
    ],
  });

  const raw = completion.choices[0]?.message?.content;
  if (!raw) throw new Error("Geen interne-linkvoorstel ontvangen.");

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("Interne-linkantwoord was geen geldige JSON.");
  }

  const validated = linkResultSchema.safeParse(parsed);
  if (!validated.success) throw new Error("Interne-linkantwoord voldeed niet aan het verwachte formaat.");

  const document = normalizeBlogDocument(input.title, validated.data.bodyHtml);
  assertNewInternalLinksOnly(input.bodyHtml, document.bodyHtml, allowedUrls);

  const titleSet = new Set(validated.data.linkedTitles.map((t) => t.trim().toLowerCase()));
  const linked = withUrl.filter(
    (t) => titleSet.has(t.title.toLowerCase()) || document.bodyHtml.includes(t.url),
  );

  if (linked.length < 1) {
    throw new Error("Het model voegde geen geldige interne links toe. Probeer opnieuw.");
  }

  return { bodyHtml: document.bodyHtml, linked };
}

function extractHttpHrefs(html: string): Set<string> {
  const hrefs = new Set<string>();
  const hrefPattern = /<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = hrefPattern.exec(html)) !== null) {
    const href = match[1].trim();
    if (href.startsWith("http")) hrefs.add(href);
  }
  return hrefs;
}

/** Alleen nieuw toegevoegde http(s)-links moeten uit de kandidatenlijst komen. */
export function assertNewInternalLinksOnly(
  previousHtml: string,
  nextHtml: string,
  allowedUrls: Set<string>,
): void {
  const before = extractHttpHrefs(previousHtml);
  for (const href of extractHttpHrefs(nextHtml)) {
    if (before.has(href)) continue;
    if (!allowedUrls.has(href)) {
      throw new Error(`Ongeoorloofde nieuwe link in voorstel: ${href}`);
    }
  }
}

export function blogTargetFromConcept(row: {
  id: string;
  title: string | null;
  publishedUrl: string | null;
  sourceText?: string;
  bodyPlain?: string;
}): BlogInternalLinkTarget | null {
  const url = row.publishedUrl?.trim() ?? "";
  const title = row.title?.trim() ?? "";
  if (!url || !title) return null;
  return {
    conceptId: row.id,
    title,
    url,
    excerpt: excerptFromPlain(row.bodyPlain ?? row.sourceText ?? ""),
    source: "vice",
  };
}

export function blogTargetFromCrawlPage(page: {
  url: string;
  title: string;
  pageType?: string;
}): BlogInternalLinkTarget | null {
  const url = page.url.trim();
  const title = page.title.trim() || url;
  if (!url.startsWith("http")) return null;
  if (page.pageType && page.pageType !== "blog") return null;
  return {
    conceptId: null,
    title,
    url,
    excerpt: "",
    source: "crawl",
  };
}