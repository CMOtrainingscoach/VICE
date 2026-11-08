import { z } from "zod";
import { randomBytes } from "node:crypto";

export const LAYOUT_VERSION = 1;

const nodeType = z.enum([
  "section",
  "container",
  "column",
  "heading",
  "text",
  "image",
  "button",
  "spacer",
]);

export type LayoutNodeType = z.infer<typeof nodeType>;

const baseProps = z.record(z.string(), z.unknown()).optional();

export const layoutNodeSchema: z.ZodType<LayoutNode> = z.lazy(() =>
  z.object({
    id: z.string().min(1),
    type: nodeType,
    props: baseProps.default({}),
    children: z.array(layoutNodeSchema).optional(),
  }),
);

export type LayoutNode = {
  id: string;
  type: LayoutNodeType;
  props?: Record<string, unknown>;
  children?: LayoutNode[];
};

export const layoutDocumentSchema = z.object({
  version: z.literal(LAYOUT_VERSION),
  name: z.string().optional(),
  styleTokens: z
    .object({
      primaryColorRole: z.string().optional(),
      bodyFontRole: z.string().optional(),
    })
    .optional(),
  root: z.array(layoutNodeSchema),
});

export type LayoutDocument = z.infer<typeof layoutDocumentSchema>;

export function newNodeId(): string {
  return randomBytes(8).toString("hex");
}

export function emptyLayoutDocument(name?: string): LayoutDocument {
  return {
    version: LAYOUT_VERSION,
    name,
    root: [
      {
        id: newNodeId(),
        type: "section",
        props: { padding: "48px 24px", backgroundRole: "surface" },
        children: [
          {
            id: newNodeId(),
            type: "container",
            props: { maxWidth: "1100px" },
            children: [
              {
                id: newNodeId(),
                type: "column",
                props: { width: "100%" },
                children: [
                  {
                    id: newNodeId(),
                    type: "heading",
                    props: { text: "Welkom", level: 1, align: "left" },
                  },
                  {
                    id: newNodeId(),
                    type: "text",
                    props: {
                      text: "Pas deze pagina aan in de VICE website-editor.",
                      align: "left",
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
}

export function parseLayoutDocument(raw: unknown): LayoutDocument {
  const parsed = layoutDocumentSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  return emptyLayoutDocument();
}

export function defaultPropsForType(type: LayoutNodeType): Record<string, unknown> {
  switch (type) {
    case "section":
      return { padding: "32px 16px", backgroundRole: "surface" };
    case "container":
      return { maxWidth: "1100px" };
    case "column":
      return { width: "100%" };
    case "heading":
      return { text: "Kop", level: 2, align: "left" };
    case "text":
      return { text: "Tekst", align: "left" };
    case "image":
      return { src: "", alt: "", width: "100%" };
    case "button":
      return { text: "Meer info", href: "#", variant: "primary" };
    case "spacer":
      return { height: "24px" };
    default:
      return {};
  }
}

export function createNode(type: LayoutNodeType): LayoutNode {
  const node: LayoutNode = {
    id: newNodeId(),
    type,
    props: defaultPropsForType(type),
  };
  if (type === "section" || type === "container" || type === "column") {
    node.children = [];
  }
  return node;
}

export function findNode(root: LayoutNode[], id: string): LayoutNode | null {
  for (const node of root) {
    if (node.id === id) return node;
    if (node.children?.length) {
      const found = findNode(node.children, id);
      if (found) return found;
    }
  }
  return null;
}

export function updateNodeInTree(
  root: LayoutNode[],
  id: string,
  updater: (node: LayoutNode) => LayoutNode,
): LayoutNode[] {
  return root.map((node) => {
    if (node.id === id) return updater(node);
    if (node.children?.length) {
      return { ...node, children: updateNodeInTree(node.children, id, updater) };
    }
    return node;
  });
}

export function removeNodeFromTree(root: LayoutNode[], id: string): LayoutNode[] {
  return root
    .filter((node) => node.id !== id)
    .map((node) =>
      node.children?.length
        ? { ...node, children: removeNodeFromTree(node.children, id) }
        : node,
    );
}

export function canHaveChildren(type: LayoutNodeType): boolean {
  return type === "section" || type === "container" || type === "column";
}
