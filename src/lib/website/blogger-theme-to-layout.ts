import {
  createNode,
  emptyLayoutDocument,
  newNodeId,
  type LayoutDocument,
  type LayoutNode,
} from "@/lib/website/editor-schema";

export type BloggerThemeImportMeta = {
  sectionCount: number;
  widgetCount: number;
  variableCount: number;
  parseWarnings: string[];
};

function attrValue(openTag: string, name: string): string {
  const re = new RegExp(`\\b${name}\\s*=\\s*['"]([^'"]*)['"]`, "i");
  return openTag.match(re)?.[1]?.trim() ?? "";
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function cdataBlocks(inner: string): string[] {
  return [...inner.matchAll(/<!\[CDATA\[([\s\S]*?)\]\]>/g)].map((m) => m[1] ?? "").filter(Boolean);
}

function firstImageSrc(inner: string): string {
  const match = inner.match(/<img[^>]+src\s*=\s*['"]([^'"]+)['"]/i);
  return match?.[1]?.trim() ?? "";
}

function parseVariables(xml: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of xml.matchAll(/<b:Variable\b([^>]*)\/?>/gi)) {
    const tag = m[0];
    const name = attrValue(tag, "name");
    const value = attrValue(tag, "value");
    if (name) out[name] = value;
  }
  return out;
}

const SECTION_LABELS: Record<string, string> = {
  header: "Header",
  main: "Hoofdinhoud",
  sidebar: "Zijbalk",
  footer: "Footer",
  navbar: "Navigatie",
};

function sectionLabel(sectionId: string, sectionClass: string): string {
  const key = (sectionId || sectionClass).toLowerCase();
  return SECTION_LABELS[key] ?? (sectionId || sectionClass || "Sectie");
}

function widgetToNodes(widgetTag: string, widgetBody: string): LayoutNode[] {
  const type = attrValue(widgetTag, "type");
  const title = attrValue(widgetTag, "title");
  const nodes: LayoutNode[] = [];

  const cdata = cdataBlocks(widgetBody).join("\n");
  const plain = stripHtml(cdata || widgetBody);

  switch (type) {
    case "Header": {
      const h = createNode("heading");
      h.props = { ...h.props, text: title || "Header", level: 1, align: "center" };
      nodes.push(h);
      if (plain && plain.length > 2) {
        const t = createNode("text");
        t.props = { ...t.props, text: plain.slice(0, 800), align: "center" };
        nodes.push(t);
      }
      break;
    }
    case "Blog": {
      const h = createNode("heading");
      h.props = { ...h.props, text: title || "Blog", level: 2, align: "left" };
      nodes.push(h);
      const t = createNode("text");
      t.props = {
        ...t.props,
        text: "Recente blogberichten (weergave zoals in je Blogger-theme).",
        align: "left",
      };
      nodes.push(t);
      break;
    }
    case "HTML":
    case "Text": {
      const img = firstImageSrc(cdata || widgetBody);
      if (img) {
        const im = createNode("image");
        im.props = { ...im.props, src: img, alt: title || "", width: "100%" };
        nodes.push(im);
      }
      if (plain) {
        const t = createNode("text");
        t.props = { ...t.props, text: plain.slice(0, 2000), align: "left" };
        nodes.push(t);
      } else if (title) {
        const h = createNode("heading");
        h.props = { ...h.props, text: title, level: 3, align: "left" };
        nodes.push(h);
      }
      break;
    }
    case "Image": {
      const src = firstImageSrc(widgetBody) || attrValue(widgetTag, "src");
      const im = createNode("image");
      im.props = { ...im.props, src, alt: title || "Afbeelding", width: "100%" };
      nodes.push(im);
      break;
    }
    case "LinkList":
    case "PageList":
    case "Labels": {
      const h = createNode("heading");
      h.props = { ...h.props, text: title || type, level: 3, align: "left" };
      nodes.push(h);
      const t = createNode("text");
      t.props = { ...t.props, text: plain.slice(0, 1200) || `Widget: ${type}`, align: "left" };
      nodes.push(t);
      break;
    }
    default: {
      const h = createNode("heading");
      h.props = { ...h.props, text: title || type || "Widget", level: 3, align: "left" };
      nodes.push(h);
      if (plain) {
        const t = createNode("text");
        t.props = { ...t.props, text: plain.slice(0, 1200), align: "left" };
        nodes.push(t);
      }
    }
  }

  nodes.push(Object.assign(createNode("spacer"), { props: { height: "12px" } }));
  return nodes;
}

function sectionBackground(sectionId: string, vars: Record<string, string>): string | undefined {
  const id = sectionId.toLowerCase();
  if (id.includes("header") || id === "navbar") {
    return vars["header.background.color"] || vars["tabs.background.color"];
  }
  if (id.includes("footer")) return vars["footer.background.color"];
  if (id.includes("sidebar")) return vars["sidebar.background.color"];
  return vars["body.background.color"] || vars["content.background.color"];
}

function buildViceSection(
  sectionId: string,
  sectionClass: string,
  widgets: LayoutNode[],
  vars: Record<string, string>,
): LayoutNode {
  const section = createNode("section");
  const bg = sectionBackground(sectionId, vars);
  const label = sectionLabel(sectionId, sectionClass);
  section.props = {
    ...section.props,
    padding: sectionId.toLowerCase().includes("header") ? "24px 16px" : "32px 16px",
    backgroundRole: "surface",
    ...(bg ? { backgroundColor: bg } : {}),
    bloggerSectionId: sectionId,
    sectionLabel: label,
  };

  if (widgets.length === 0) {
    const h = createNode("heading");
    h.props = { text: label, level: 2, align: "left" };
    widgets = [h];
  }

  const lead = createNode("heading");
  lead.props = {
    text: label,
    level: sectionId.toLowerCase().includes("header") ? 2 : 3,
    align: "left",
  };

  const container = createNode("container");
  const column = createNode("column");
  column.children = [lead, ...widgets];
  container.children = [column];
  section.children = [container];
  return section;
}

export function bloggerThemeToLayout(xml: string): { document: LayoutDocument; meta: BloggerThemeImportMeta } {
  const warnings: string[] = [];
  const vars = parseVariables(xml);
  const sections: LayoutNode[] = [];
  let widgetCount = 0;

  const sectionMatches = [...xml.matchAll(/<b:section\b([^>]*)>([\s\S]*?)<\/b:section>/gi)];
  if (sectionMatches.length === 0) {
    warnings.push("Geen b:section gevonden; standaard lay-out gebruikt.");
    return {
      document: emptyLayoutDocument("Blogger theme"),
      meta: { sectionCount: 0, widgetCount: 0, variableCount: Object.keys(vars).length, parseWarnings: warnings },
    };
  }

  for (const match of sectionMatches) {
    const open = match[0].split(">")[0] ?? "";
    const body = match[2] ?? "";
    const sectionId = attrValue(open, "id");
    const sectionClass = attrValue(open, "class");
    const widgets: LayoutNode[] = [];

    const widgetMatches = [...body.matchAll(/<b:widget\b([^>]*)>([\s\S]*?)<\/b:widget>/gi)];
    for (const wm of widgetMatches) {
      widgetCount += 1;
      const wTag = wm[0].split(">")[0] ?? "";
      const wBody = wm[2] ?? "";
      widgets.push(...widgetToNodes(wTag, wBody));
    }

    sections.push(buildViceSection(sectionId, sectionClass, widgets, vars));
  }

  const doc: LayoutDocument = {
    version: 1,
    name: "Blogger theme import",
    styleTokens: {
      primaryColorRole: "primary",
      bodyFontRole: "body",
    },
    root: sections,
  };

  return {
    document: doc,
    meta: {
      sectionCount: sections.length,
      widgetCount,
      variableCount: Object.keys(vars).length,
      parseWarnings: warnings,
    },
  };
}
