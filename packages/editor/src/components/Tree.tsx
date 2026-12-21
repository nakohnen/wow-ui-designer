// The widget hierarchy. Click selects; double-click renames; drag a row to
// put it before, after or inside another; drop a palette item on a
// container to add a widget there.
import { useState } from "react";
import { CATALOG, computeRects, newId, type Layout, type WidgetType } from "@wow-ui-designer/core";
import { useStore } from "../context";
import { useEditor } from "../store";
import { addOps, LUA_IDENT, treeDropOps, type DropWhere } from "../editOps";
import { isContainer, WIDGET_MIME } from "./Canvas";

const ROW_MIME = "application/x-wow-tree-row";

export function Tree() {
  const store = useStore();
  const layout = useEditor(store, (s) => s.layout);
  const selection = useEditor(store, (s) => s.selection);
  const [over, setOver] = useState<{ id: string; where: DropWhere } | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  if (!layout) return <div className="tree" />;

  const whereFor = (e: React.DragEvent, id: string): DropWhere => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const f = r.height ? (e.clientY - r.top) / r.height : 0.5;
    const container = isContainer(layout.widgets[id].type);
    if (id === layout.root) return "inside";
    if (container) return f < 0.25 ? "before" : f > 0.75 ? "after" : "inside";
    return f < 0.5 ? "before" : "after";
  };

  const onDrop = (e: React.DragEvent, target: string) => {
    e.preventDefault();
    const where = whereFor(e, target);
    setOver(null);
    const row = e.dataTransfer.getData(ROW_MIME);
    if (row) {
      store.commit(treeDropOps(layout, row, target, where, isContainer));
      return;
    }
    const type = e.dataTransfer.getData(WIDGET_MIME) as WidgetType;
    if (type && CATALOG[type]) {
      const parent = where === "inside" ? target : (layout.widgets[target].parent ?? layout.root);
      if (!isContainer(layout.widgets[parent].type)) return;
      const rects = computeRects(layout);
      const p = rects[parent];
      const id = newId(layout, type);
      store.commit(
        addOps(layout, rects, type, parent, id, p ? p.x + p.w / 2 : 0, p ? p.y + p.h / 2 : 0, CATALOG[type].defaultSize),
        id,
      );
    }
  };

  const rename = (id: string, to: string) => {
    setEditing(null);
    if (to && to !== id && LUA_IDENT.test(to) && !layout.widgets[to]) store.commit([{ op: "rename", id, to }], to);
  };

  const row = (id: string, depth: number): React.ReactNode => {
    const w = layout.widgets[id];
    if (!w) return null;
    const cls = ["tree-row", id === selection ? "selected" : "", over?.id === id ? `drop-${over.where}` : ""].join(" ");
    return (
      <div key={id}>
        <div
          className={cls}
          data-testid={`tree-${id}`}
          style={{ paddingLeft: 6 + depth * 14 }}
          draggable={id !== layout.root && editing !== id}
          onClick={() => store.select(id)}
          onDoubleClick={() => setEditing(id)}
          onDragStart={(e) => {
            e.dataTransfer.setData(ROW_MIME, id);
            e.dataTransfer.effectAllowed = "move";
          }}
          onDragOver={(e) => {
            const types = Array.from(e.dataTransfer.types);
            if (!types.includes(ROW_MIME) && !types.includes(WIDGET_MIME)) return;
            e.preventDefault();
            e.stopPropagation();
            setOver({ id, where: whereFor(e, id) });
          }}
          onDragLeave={() => setOver((o) => (o?.id === id ? null : o))}
          onDrop={(e) => onDrop(e, id)}
        >
          {editing === id ? (
            <RenameBox id={id} layout={layout} onDone={(to) => rename(id, to)} onCancel={() => setEditing(null)} />
          ) : (
            <>
              <span className="tree-id">{id}</span>
              <span className="tree-type">{w.type}</span>
              {w.editorHidden && <span className="tree-type">hidden</span>}
            </>
          )}
        </div>
        {w.children.map((c) => row(c, depth + 1))}
      </div>
    );
  };

  return (
    <div className="tree" data-testid="tree">
      {row(layout.root, 0)}
    </div>
  );
}

function RenameBox(props: { id: string; layout: Layout; onDone: (to: string) => void; onCancel: () => void }) {
  const [v, setV] = useState(props.id);
  const bad = !LUA_IDENT.test(v) || (v !== props.id && !!props.layout.widgets[v]);
  return (
    <input
      autoFocus
      className={`rename${bad ? " invalid" : ""}`}
      value={v}
      aria-label="New id"
      onChange={(e) => setV(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onBlur={() => props.onDone(v)}
      onKeyDown={(e) => {
        if (e.key === "Enter") props.onDone(v);
        if (e.key === "Escape") props.onCancel();
      }}
    />
  );
}
