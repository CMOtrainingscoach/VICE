import type { LayoutDocument, LayoutNode } from "@/lib/website/editor-schema";

function elId(): string {
  return Math.random().toString(16).slice(2, 10);
}

function widgetHeading(node: LayoutNode) {
  const level = Math.min(6, Math.max(1, Number(node.props?.level) || 2));
  return {
    id: elId(),
    elType: "widget",
    widgetType: "heading",
    settings: {
      title: String(node.props?.text ?? ""),
      header_size: `h${level}`,
      align: String(node.props?.align ?? "left"),
    },
  };
}

function widgetText(node: LayoutNode) {
  return {
    id: elId(),
    elType: "widget",
    widgetType: "text-editor",
    settings: {
      editor: String(node.props?.text ?? "").replace(/\n/g, "<br/>"),
      align: String(node.props?.align ?? "left"),
    },
  };
}

function widgetImage(node: LayoutNode) {
  return {
    id: elId(),
    elType: "widget",
    widgetType: "image",
    settings: {
      image: { url: String(node.props?.src ?? "") },
      image_size: "full",
      align: "center",
    },
  };
}

function widgetButton(node: LayoutNode) {
  return {
    id: elId(),
    elType: "widget",
    widgetType: "button",
    settings: {
      text: String(node.props?.text ?? "Meer info"),
      link: { url: String(node.props?.href ?? "#") },
      align: "left",
    },
  };
}

function widgetSpacer(node: LayoutNode) {
  return {
    id: elId(),
    elType: "widget",
    widgetType: "spacer",
    settings: {
      space: { size: parseInt(String(node.props?.height ?? "24"), 10) || 24, unit: "px" },
    },
  };
}

function mapWidgets(nodes: LayoutNode[]): unknown[] {
  const out: unknown[] = [];
  for (const node of nodes) {
    if (node.type === "heading") out.push(widgetHeading(node));
    else if (node.type === "text") out.push(widgetText(node));
    else if (node.type === "image") out.push(widgetImage(node));
    else if (node.type === "button") out.push(widgetButton(node));
    else if (node.type === "spacer") out.push(widgetSpacer(node));
    else if (node.children?.length) out.push(...mapWidgets(node.children));
  }
  return out;
}

function columnFromNode(node: LayoutNode): unknown {
  const elements = node.children?.length ? mapWidgets(node.children) : [];
  return {
    id: elId(),
    elType: "column",
    settings: { _column_size: 100 },
    elements,
  };
}

function sectionFromNode(node: LayoutNode): unknown {
  const columns: unknown[] = [];
  if (node.type === "section") {
    const walk = (children: LayoutNode[]) => {
      for (const child of children) {
        if (child.type === "column") columns.push(columnFromNode(child));
        else if (child.type === "container" && child.children?.length) walk(child.children);
        else if (child.children?.length) walk(child.children);
      }
    };
    walk(node.children ?? []);
  }
  if (!columns.length) {
    columns.push({
      id: elId(),
      elType: "column",
      settings: { _column_size: 100 },
      elements: mapWidgets(node.children ?? []),
    });
  }
  return {
    id: elId(),
    elType: "section",
    settings: { padding: { unit: "px", top: "32", right: "16", bottom: "32", left: "16", isLinked: false } },
    elements: columns,
  };
}

export function exportElementorJson(document: LayoutDocument): string {
  const content = document.root
    .filter((n) => n.type === "section")
    .map((n) => sectionFromNode(n));
  const payload = content.length ? content : [sectionFromNode({ id: "x", type: "section", children: document.root })];
  return JSON.stringify(payload, null, 2);
}
