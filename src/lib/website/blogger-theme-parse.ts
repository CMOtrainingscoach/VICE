export type BloggerThemeSummary = {
  skinId: string;
  layoutIds: string[];
  cssSnippet: string;
  variableNames: string[];
  importSectionCount?: number;
  importWidgetCount?: number;
  importWarnings?: string[];
  importedAt?: string;
};

const MAX_CSS = 12_000;

export function parseBloggerThemeXml(xml: string): BloggerThemeSummary {
  const skinMatch = xml.match(/<(?:[\w:]+:)?Skin\b[^>]*\bid\s*=\s*['"]([^'"]+)['"]/i);
  const layoutIdMatches = [...xml.matchAll(/<(?:[\w:]+:)?(?:Layout|layout)\b[^>]*\bid\s*=\s*['"]([^'"]+)['"]/gi)];
  const cssMatch = xml.match(/<(?:[\w:]+:)?Variable\b[^>]*\bname\s*=\s*['"]body\.text\.color['"][^>]*\bvalue\s*=\s*['"]([^'"]+)['"]/i);
  const variableMatches = [
    ...xml.matchAll(/<(?:[\w:]+:)?Variable\b[^>]*\bname\s*=\s*['"]([^'"]+)['"]/gi),
  ];
  const cssBlocks = [...xml.matchAll(/<!\[CDATA\[([\s\S]*?)\]\]>/g)]
    .map((m) => m[1] ?? "")
    .filter((block) => block.includes("{") && block.includes("}"))
    .join("\n");

  return {
    skinId: skinMatch?.[1]?.trim() ?? "",
    layoutIds: [...new Set(layoutIdMatches.map((m) => m[1]?.trim()).filter(Boolean))].slice(0, 40),
    cssSnippet: cssBlocks.slice(0, MAX_CSS),
    variableNames: [...new Set(variableMatches.map((m) => m[1]?.trim()).filter(Boolean))].slice(0, 60),
    ...(cssMatch?.[1] ? { sampleTextColor: cssMatch[1] } : {}),
  } as BloggerThemeSummary & { sampleTextColor?: string };
}
