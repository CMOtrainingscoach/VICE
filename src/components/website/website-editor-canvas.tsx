"use client";

import {
  DndContext,
  closestCenter,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  canHaveChildren,
  createNode,
  findNode,
  type LayoutDocument,
  type LayoutNode,
  type LayoutNodeType,
  removeNodeFromTree,
} from "@/lib/website/editor-schema";

const PALETTE: { type: LayoutNodeType; label: string }[] = [
  { type: "section", label: "Sectie" },
  { type: "container", label: "Container" },
  { type: "column", label: "Kolom" },
  { type: "heading", label: "Kop" },
  { type: "text", label: "Tekst" },
  { type: "image", label: "Afbeelding" },
  { type: "button", label: "Knop" },
  { type: "spacer", label: "Ruimte" },
];

function moveRootItem(root: LayoutNode[], activeId: string, overId: string): LayoutNode[] {
  const oldIndex = root.findIndex((n) => n.id === activeId);
  const newIndex = root.findIndex((n) => n.id === overId);
  if (oldIndex < 0 || newIndex < 0 || oldIndex === newIndex) return root;
  const next = [...root];
  const [item] = next.splice(oldIndex, 1);
  next.splice(newIndex, 0, item);
  return next;
}

function appendToParent(root: LayoutNode[], parentId: string, node: LayoutNode): LayoutNode[] {
  const walk = (nodes: LayoutNode[]): LayoutNode[] =>
    nodes.map((n) => {
      if (n.id === parentId && canHaveChildren(n.type)) {
        return { ...n, children: [...(n.children ?? []), node] };
      }
      if (n.children?.length) return { ...n, children: walk(n.children) };
      return n;
    });
  return walk(root);
}

function defaultParentForWidget(root: LayoutNode[]): string | null {
  for (const section of root) {
    const container = section.children?.find((c) => c.type === "container");
    const column = container?.children?.find((c) => c.type === "column");
    if (column) return column.id;
  }
  return root[0]?.id ?? null;
}

function flattenNodes(nodes: LayoutNode[], depth = 0): { node: LayoutNode; depth: number }[] {
  const out: { node: LayoutNode; depth: number }[] = [];
  for (const node of nodes) {
    out.push({ node, depth });
    if (node.children?.length) out.push(...flattenNodes(node.children, depth + 1));
  }
  return out;
}

function SortableRow({
  node,
  depth,
  selectedId,
  onSelect,
  onRemove,
}: {
  node: LayoutNode;
  depth: number;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  const sortable = useSortable({ id: node.id });
  const style = {
    transform: CSS.Transform.toString(sortable.transform),
    transition: sortable.transition,
    paddingLeft: depth * 12,
  };
  const active = selectedId === node.id;
  return (
    <div
      ref={sortable.setNodeRef}
      style={style}
      className={`flex items-center gap-1 border-b border-vice-border py-1.5 pr-2 ${active ? "bg-vice-gold/10" : ""}`}
    >
      <button type="button" className="text-vice-text-muted" {...sortable.attributes} {...sortable.listeners}>
        <GripVertical className="size-4" />
      </button>
      <button type="button" className="min-w-0 flex-1 truncate text-left text-sm" onClick={() => onSelect(node.id)}>
        {node.props?.sectionLabel ? String(node.props.sectionLabel) : node.type}
        {node.props?.text ? ` — ${String(node.props.text).slice(0, 40)}` : ""}
      </button>
      <button type="button" className="text-vice-text-muted hover:text-red-600" onClick={() => onRemove(node.id)}>
        <Trash2 className="size-4" />
      </button>
    </div>
  );
}

export function WebsiteEditorCanvas({
  document,
  selectedId,
  onSelect,
  onChange,
}: {
  document: LayoutDocument;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onChange: (doc: LayoutDocument) => void;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const selected = selectedId ? findNode(document.root, selectedId) : null;

  function addType(type: LayoutNodeType) {
    const node = createNode(type);
    let root = document.root;
    if (type === "section") {
      root = [...root, node];
    } else {
      let parentId: string | null = null;
      if (selected && canHaveChildren(selected.type)) parentId = selected.id;
      else parentId = defaultParentForWidget(root);
      if (!parentId) {
        const section = createNode("section");
        const container = createNode("container");
        const column = createNode("column");
        container.children = [column];
        section.children = [container];
        root = [...root, section];
        parentId = column.id;
      }
      root = appendToParent(root, parentId, node);
    }
    onChange({ ...document, root });
    onSelect(node.id);
  }

  function onDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const activeNode = findNode(document.root, String(active.id));
    if (!activeNode || activeNode.type !== "section") return;
    onChange({ ...document, root: moveRootItem(document.root, String(active.id), String(over.id)) });
  }

  function onRemove(id: string) {
    onChange({ ...document, root: removeNodeFromTree(document.root, id) });
    if (selectedId === id) onSelect(null);
  }

  const flat = flattenNodes(document.root);
  const rootSectionIds = document.root.filter((n) => n.type === "section").map((n) => n.id);

  return (
    <div className="grid gap-4 lg:grid-cols-[200px_1fr]">
      <div className="space-y-1 rounded-md border border-vice-border bg-vice-bg p-2">
        <p className="px-1 text-xs font-medium uppercase text-vice-text-muted">Blokken</p>
        {PALETTE.map((item) => (
          <Button
            key={item.type}
            type="button"
            variant="secondary"
            className="h-8 w-full justify-start text-xs"
            onClick={() => addType(item.type)}
          >
            + {item.label}
          </Button>
        ))}
      </div>
      <div className="max-h-80 overflow-y-auto rounded-md border border-vice-border bg-vice-surface">
        <p className="border-b border-vice-border px-3 py-2 text-xs font-medium uppercase text-vice-text-muted">
          Structuur
        </p>
        {flat.length === 0 ? (
          <p className="p-4 text-sm text-vice-text-muted">Voeg een sectie toe.</p>
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={rootSectionIds} strategy={verticalListSortingStrategy}>
              {flat.map(({ node, depth }) => (
                <SortableRow
                  key={node.id}
                  node={node}
                  depth={depth}
                  selectedId={selectedId}
                  onSelect={onSelect}
                  onRemove={onRemove}
                />
              ))}
            </SortableContext>
          </DndContext>
        )}
      </div>
    </div>
  );
}
