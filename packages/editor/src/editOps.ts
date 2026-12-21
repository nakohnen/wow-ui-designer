// Builds the operations the editor sends for what the user does: moving,
// resizing, re-anchoring, adding, duplicating, and dragging in the tree.
// Pure functions over the layout and its computed rectangles.
import { drawnWidgets, gameFrameSpec, CATALOG, type Anchor, type Layout, type Op, type Point, type Rect, type ScriptName, type Widget, type WidgetType } from "@wow-ui-designer/core";
import { offsetsFor, placement, tidy } from "./geometry";

/** The widget and all widgets under it, the widget first. */
export function subtree(layout: Layout, id: string): string[] {
  const out: string[] = [];
  const walk = (x: string) => {
    if (!layout.widgets[x]) return;
    out.push(x);
    for (const c of layout.widgets[x].children) walk(c);
  };
  walk(id);
  return out;
}

/** Whether `a` is `b` or lies under it. */
export function isWithin(layout: Layout, a: string, b: string): boolean {
  let cur: string | undefined = a;
  while (cur) {
    if (cur === b) return true;
    cur = layout.widgets[cur]?.parent;
  }
  return false;
}

/**
 * Moving by (dx, dy) screen units: the anchors keep their points and what
 * they're relative to; their offsets shift (x right, y up, as in WoW). A
 * widget without anchors gets one (CENTER on its parent) where it was put.
 */
export function moveOps(layout: Layout, rects: Record<string, Rect>, id: string, dx: number, dy: number): Op[] {
  const w = layout.widgets[id];
  const mx = tidy(dx);
  const my = tidy(-dy);
  if (mx === 0 && my === 0) return [];
  let anchors: Anchor[];
  if (w.anchors.length) {
    anchors = w.anchors.map((a) => ({ ...a, x: tidy((a.x ?? 0) + mx), y: tidy((a.y ?? 0) + my) }));
  } else {
    const r = rects[id];
    if (!r) return [];
    anchors = placement(layout, rects, id, { ...r, x: r.x + mx, y: r.y - my }).anchors;
  }
  return [{ op: "update", id, set: { anchors } }];
}

/** Resizing: offsets and the size where the anchors don't fix it. */
export function resizeOps(layout: Layout, rects: Record<string, Rect>, id: string, to: Rect): Op[] {
  const { anchors, size } = placement(layout, rects, id, to);
  const w = layout.widgets[id];
  const set: { anchors?: Anchor[]; size?: { w?: number; h?: number } } = {};
  if (!sameAnchors(w.anchors, anchors)) set.anchors = anchors;
  if (JSON.stringify(w.size ?? {}) !== JSON.stringify(size)) set.size = size;
  return Object.keys(set).length ? [{ op: "update", id, set }] : [];
}

/**
 * Alt-drag: the widget's point closest to the target point is anchored to
 * the target's point, keeping where the widget was dropped and its size.
 */
export function reanchorOps(
  layout: Layout,
  rects: Record<string, Rect>,
  id: string,
  to: Rect,
  target: string,
  relativePoint: Point,
  point: Point,
): Op[] {
  const w = layout.widgets[id];
  const relativeTo = target === w.parent ? "$parent" : target;
  const a: Anchor = { point, relativeTo, relativePoint };
  const off = offsetsFor(a, to, rects[target]);
  const anchor: Anchor = { ...a, x: off.x, y: off.y };
  return [{ op: "update", id, set: { anchors: [anchor], size: { w: tidy(to.w), h: tidy(to.h) } } }];
}

/** A new widget of `type` under `parent`, centred on the screen point (x, y). */
export function addOps(
  layout: Layout,
  rects: Record<string, Rect>,
  type: WidgetType,
  parent: string,
  id: string,
  x: number,
  y: number,
  size: { w: number; h: number },
): Op[] {
  // a GameTab sits in its game frame's tab row and a grip at its parent's bottom right: no anchors
  if (type === "GameTab" || type === "ResizeGrip") {
    return [{ op: "add", widget: { id, type, parent, anchors: [], props: {}, scripts: {} } }];
  }
  const p = rects[parent];
  const rect: Rect = { x: tidy(x - size.w / 2), y: tidy(y - size.h / 2), w: size.w, h: size.h };
  const a: Anchor = { point: "TOPLEFT", relativeTo: "$parent", relativePoint: "TOPLEFT" };
  const off = p ? offsetsFor(a, rect, p) : { x: 0, y: 0 };
  return [
    {
      op: "add",
      widget: {
        id,
        type,
        parent,
        anchors: [{ ...a, x: off.x, y: off.y }],
        size: { w: size.w, h: size.h },
        props: {},
        scripts: {},
      },
    },
  ];
}

/** A free id like `base`, `base2`, `base3` ... */
export function uniqueId(taken: Set<string>, base: string): string {
  const stem = base.replace(/\d+$/, "") || "widget";
  let n = 2;
  let id = `${stem}${n}`;
  while (taken.has(id)) id = `${stem}${++n}`;
  return id;
}

/**
 * Copies a widget and everything under it, next to the original. Anchors
 * between copied widgets point at the copies; the top copy is shifted.
 */
export function duplicateOps(layout: Layout, id: string, shift = { x: 10, y: -10 }): { ops: Op[]; newId: string } {
  const ids = subtree(layout, id);
  const taken = new Set(Object.keys(layout.widgets));
  const map = new Map<string, string>();
  for (const x of ids) {
    const n = uniqueId(taken, x);
    taken.add(n);
    map.set(x, n);
  }
  const src = layout.widgets[id];
  const parent = src.parent!;
  const index = layout.widgets[parent].children.indexOf(id) + 1;
  const ops: Op[] = ids.map((x, i) => {
    const w = layout.widgets[x];
    let anchors = w.anchors.map((a) =>
      a.relativeTo && map.has(a.relativeTo) ? { ...a, relativeTo: map.get(a.relativeTo)! } : { ...a },
    );
    if (i === 0) {
      anchors = anchors.length
        ? anchors.map((a) => ({ ...a, x: (a.x ?? 0) + shift.x, y: (a.y ?? 0) + shift.y }))
        : [{ point: "CENTER", x: shift.x, y: shift.y }];
    }
    const copy: Omit<Widget, "children"> = {
      id: map.get(x)!,
      type: w.type,
      parent: i === 0 ? parent : map.get(w.parent!)!,
      anchors,
      props: structuredClone(w.props),
      scripts: structuredClone(w.scripts),
    };
    if (w.size) copy.size = { ...w.size };
    if (w.editorHidden) copy.editorHidden = true;
    // A global name must stay unique, so copies don't get one.
    return i === 0 ? { op: "add", widget: copy, index } : { op: "add", widget: copy };
  });
  return { ops, newId: map.get(id)! };
}

export type DropWhere = "before" | "after" | "inside";

/**
 * Dropping tree row `id` before, after or inside row `target`. Returns no
 * ops when the drop isn't allowed (onto itself or under itself, beside the
 * root) or changes nothing.
 */
export function treeDropOps(
  layout: Layout,
  id: string,
  target: string,
  where: DropWhere,
  canHaveChildren: (t: WidgetType) => boolean,
): Op[] {
  const w = layout.widgets[id];
  const t = layout.widgets[target];
  if (!w || !t || id === layout.root || isWithin(layout, target, id)) return [];
  let parent: string;
  let index: number;
  if (where === "inside") {
    if (!canHaveChildren(t.type)) return [];
    parent = target;
    index = t.children.filter((c) => c !== id).length;
  } else {
    if (!t.parent) return [];
    parent = t.parent;
    const siblings = layout.widgets[parent].children.filter((c) => c !== id);
    index = siblings.indexOf(target) + (where === "after" ? 1 : 0);
  }
  if (parent === w.parent) {
    const now = layout.widgets[parent].children.indexOf(id);
    if (now === index) return [];
    return [{ op: "reorder", id, index }];
  }
  return [{ op: "reparent", id, parent, index }];
}

/** "saveButton" + "OnClick" gives "OnSaveButtonClick". */
export function suggestHandler(id: string, script: ScriptName): string {
  const name = id.charAt(0).toUpperCase() + id.slice(1);
  return `On${name}${script.replace(/^On/, "")}`;
}

/** Every handler name bound anywhere in the layout, sorted. */
export function existingHandlers(layout: Layout): string[] {
  const s = new Set<string>();
  for (const w of Object.values(layout.widgets)) {
    for (const b of Object.values(w.scripts)) if (b?.handler) s.add(b.handler);
  }
  return [...s].sort();
}

export const LUA_IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

function sameAnchors(a: Anchor[], b: Anchor[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** The ids whose widget differs between two layouts (added or changed; children lists aside). */
export function changedIds(before: Layout | null, after: Layout): string[] {
  const out: string[] = [];
  for (const [id, w] of Object.entries(after.widgets)) {
    const old = before?.widgets[id];
    // A parent whose list of children changed isn't itself changed: flashing
    // the whole window for a new button would hide what's new.
    if (!old || stableStringify({ ...old, children: [] }) !== stableStringify({ ...w, children: [] })) out.push(id);
  }
  return out;
}

/** JSON with object keys sorted, so equal data gives equal text. */
export function stableStringify(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}

/**
 * Widgets in drawing order: parents before children, later siblings on top
 * (only what the canvas draws: not the pages of tabs that aren't chosen).
 */
export function drawOrder(layout: Layout): string[] {
  try {
    return drawnWidgets(layout);
  } catch {
    return subtree(layout, layout.root);
  }
}

/** Every drawn widget containing screen point (x, y), the topmost first. */
export function hitAll(layout: Layout, rects: Record<string, Rect>, x: number, y: number): string[] {
  return drawOrder(layout)
    .filter((id) => {
      const r = rects[id];
      return r && !layout.widgets[id].editorHidden && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
    })
    .reverse();
}

/** An id for a game frame's stand-in: "AuctionHouseFrame" gives "auctionHouse" (or auctionHouse2, ...). */
export function gameFrameId(layout: Layout, frame: string): string {
  const stem = (frame.charAt(0).toLowerCase() + frame.slice(1)).replace(/Frame$/, "") || "gameFrame";
  const base = LUA_IDENT.test(stem) ? stem : "gameFrame";
  if (!layout.widgets[base]) return base;
  return uniqueId(new Set(Object.keys(layout.widgets)), base);
}

/**
 * Dropping a game frame from the palette at screen point (x, y). On a fresh
 * layout (a root Window with nothing in it) the layout becomes one on that
 * game frame: the root turns into its stand-in, where and as big as the
 * game has it. Otherwise the stand-in is added under the root, at the drop
 * point, anchored to the screen, as something to anchor to.
 */
export function gameFrameDropOps(layout: Layout, frame: string, x: number, y: number): { ops: Op[]; id: string } {
  const spec = gameFrameSpec(frame);
  const size = spec ? { ...spec.size } : { ...CATALOG.GameFrame.defaultSize };
  const root = layout.widgets[layout.root];
  const id = gameFrameId(layout, frame);
  // a layout on a game frame can't hold another (their additions are built at different times)
  if (root.type === "GameFrame") return { ops: [], id };
  if (root.type === "Window" && root.children.length === 0) {
    const anchors: Anchor[] = spec ? [{ ...spec.position }] : [];
    const ops: Op[] = [{ op: "update", id: root.id, set: { type: "GameFrame", props: { frame }, size, anchors, scripts: {} } }];
    if (id !== root.id) ops.push({ op: "rename", id: root.id, to: id });
    return { ops, id };
  }
  const anchor: Anchor = { point: "TOPLEFT", relativeTo: "UIParent", relativePoint: "TOPLEFT", x: tidy(x - size.w / 2), y: tidy(-(y - size.h / 2)) };
  return {
    ops: [{ op: "add", widget: { id, type: "GameFrame", parent: root.id, anchors: [anchor], size, props: { frame }, scripts: {} } }],
    id,
  };
}
