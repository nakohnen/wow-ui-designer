// Operations on a layout: the editor and the MCP tools change layouts only
// through these. applyOp never changes the layout it's given: it returns a
// new one, and the operations that undo the change (its inverse).
//
// An op that can't apply (an unknown widget, a taken id, a script the type
// doesn't have, ...) throws an Error whose message says what's wrong.
//
// In the inverse ops, null for an optional field (globalName, size,
// editorHidden; addon, handlers, screen) means "remove it": undefined
// would get lost on the way through JSON.

import type { Anchor, Layout, Op, ScriptBinding, ScriptName, Widget } from "./types.js";
import { CATALOG, isRegion } from "./catalog.js";
import { POINTS, clone, isIdentifier, isUnder, placeParent, screenOf, subtree } from "./model.js";
import { computeRects, pointOf } from "./rects.js";

export class OpError extends Error {}

const fail = (msg: string): never => {
  throw new OpError(msg);
};

function widget(layout: Layout, id: string): Widget {
  const w = layout.widgets[id];
  if (!w) fail(`No widget "${id}". Widgets: ${Object.keys(layout.widgets).join(", ")}.`);
  return w;
}

function checkAnchors(layout: Layout, id: string, anchors: unknown) {
  if (!Array.isArray(anchors)) fail(`anchors of "${id}" must be a list.`);
  for (const a of anchors as Anchor[]) {
    if (!a || typeof a !== "object") fail(`An anchor of "${id}" isn't an object.`);
    if (!POINTS.includes(a.point)) fail(`Anchor point "${a.point}" of "${id}" isn't one of ${POINTS.join(", ")}.`);
    if (a.relativePoint !== undefined && !POINTS.includes(a.relativePoint))
      fail(`Relative point "${a.relativePoint}" of "${id}" isn't one of ${POINTS.join(", ")}.`);
    if (a.x !== undefined && typeof a.x !== "number") fail(`Anchor x of "${id}" must be a number.`);
    if (a.y !== undefined && typeof a.y !== "number") fail(`Anchor y of "${id}" must be a number.`);
    if (a.relativeTo === id) fail(`"${id}" can't be anchored to itself.`);
    if (a.region !== undefined && typeof a.region !== "string") fail(`Anchor region of "${id}" must be a region's name (a text).`);
  }
}

function checkScript(w: Widget, script: ScriptName, binding: ScriptBinding | null) {
  const allowed = CATALOG[w.type].scripts;
  if (!allowed.includes(script))
    fail(`${w.type} "${w.id}" has no script ${script}. It has: ${allowed.join(", ") || "none"}.`);
  if (binding !== null) {
    if (!binding || !isIdentifier(binding.handler))
      fail(`The handler name for ${script} of "${w.id}" must be a Lua identifier (letters, digits, _).`);
  }
}

function checkProps(w: Widget, props: Record<string, unknown>) {
  const known = CATALOG[w.type].props.map((p) => p.name);
  for (const k of Object.keys(props)) {
    if (!known.includes(k)) fail(`${w.type} "${w.id}" has no property "${k}". It has: ${known.join(", ")}.`);
  }
}

/** Keeps the place of widgets anchored to ones going away: re-anchors them on their parent. */
function unhook(layout: Layout, going: Set<string>): Op[] {
  const undo: Op[] = [];
  let rects: ReturnType<typeof computeRects> | undefined;
  for (const w of Object.values(layout.widgets)) {
    if (going.has(w.id)) continue;
    if (!w.anchors.some((a) => a.relativeTo && going.has(a.relativeTo))) continue;
    rects ??= computeRects(layout);
    const old = clone(w.anchors);
    const pp = placeParent(layout, w);
    const pr = pp ? rects[pp] : { x: 0, y: 0, ...screenOf(layout) };
    const me = rects[w.id];
    w.anchors = w.anchors.map((a) => {
      if (!(a.relativeTo && going.has(a.relativeTo))) return a;
      const at = pointOf(me, a.point);
      const on = pointOf(pr, a.point);
      return { point: a.point, relativeTo: "$parent", relativePoint: a.point, x: round(at.x - on.x), y: round(on.y - at.y) };
    });
    undo.push({ op: "update", id: w.id, set: { anchors: old } });
  }
  return undo;
}

const round = (n: number) => Math.round(n * 100) / 100;

const OPTIONAL_WIDGET_FIELDS = ["globalName", "size", "editorHidden"] as const;
const UPDATABLE = ["type", "globalName", "anchors", "size", "props", "scripts", "editorHidden"];

/** Applies one op to `layout` in place; returns its inverse. */
function applyInPlace(layout: Layout, op: Op): Op[] {
  if (!op || typeof op !== "object") fail("An op must be an object like { op: \"add\", ... }.");
  switch (op.op) {
    case "add": {
      const src = op.widget;
      if (!src || typeof src !== "object") fail("add needs a widget.");
      if (!isIdentifier(src.id)) fail(`The id "${src.id}" isn't a Lua identifier (letters, digits, _; not a keyword).`);
      if (layout.widgets[src.id]) fail(`The id "${src.id}" is taken.`);
      if (!CATALOG[src.type]) fail(`Unknown widget type "${src.type}". Types: ${Object.keys(CATALOG).join(", ")}.`);
      if (!src.parent) fail(`add needs a parent for "${src.id}" (only the root has none).`);
      const parent = widget(layout, src.parent as string);
      if (!CATALOG[parent.type].canHaveChildren) fail(`${parent.type} "${parent.id}" can't hold widgets.`);
      if (src.children && src.children.length) fail("add takes a widget without children; add them after it.");
      const w: Widget = {
        id: src.id,
        type: src.type,
        parent: src.parent,
        children: [],
        anchors: clone(src.anchors ?? []),
        props: clone(src.props ?? {}),
        scripts: clone(src.scripts ?? {}),
      };
      if (src.globalName !== undefined && src.globalName !== null) w.globalName = src.globalName;
      if (src.size) w.size = clone(src.size);
      if (src.editorHidden) w.editorHidden = true;
      checkAnchors(layout, w.id, w.anchors);
      checkProps(w, w.props);
      for (const [s, b] of Object.entries(w.scripts)) checkScript(w, s as ScriptName, b ?? null);
      layout.widgets[w.id] = w;
      const i = clampIndex(op.index, parent.children.length);
      parent.children.splice(i, 0, w.id);
      return [{ op: "remove", id: w.id }];
    }

    case "update": {
      const w = widget(layout, op.id);
      const set = (op.set ?? {}) as Record<string, unknown>;
      const undo: Record<string, unknown> = {};
      for (const k of Object.keys(set)) {
        if (!UPDATABLE.includes(k)) fail(`update can't set "${k}" (it sets ${UPDATABLE.join(", ")}; use reparent or rename for the others).`);
      }
      if ("type" in set) {
        if (set.type == null) fail("update can't remove a widget's type.");
        const t = set.type as Widget["type"];
        if (!CATALOG[t]) fail(`Unknown widget type "${String(t)}".`);
        if (w.children.length && !CATALOG[t].canHaveChildren) fail(`A ${t} can't hold widgets, and "${w.id}" has some.`);
        if (w.id === layout.root && isRegion(t)) fail("The root must be a frame, not a Text or Texture.");
      }
      if ("anchors" in set) checkAnchors(layout, w.id, set.anchors ?? []);
      if ("globalName" in set && set.globalName != null && !isIdentifier(set.globalName))
        fail(`The global name "${String(set.globalName)}" isn't a Lua identifier.`);
      const record = w as unknown as Record<string, unknown>;
      for (const [k, v] of Object.entries(set)) {
        undo[k] = record[k] === undefined ? null : clone(record[k]);
        if ((v === null || v === undefined) && (OPTIONAL_WIDGET_FIELDS as readonly string[]).includes(k)) delete record[k];
        else if (v === null || v === undefined) record[k] = k === "anchors" ? [] : {};
        else record[k] = clone(v);
      }
      if ("props" in set) checkProps(w, w.props);
      if ("scripts" in set || "type" in set) {
        for (const [s, b] of Object.entries(w.scripts)) checkScript(w, s as ScriptName, b ?? null);
      }
      return [{ op: "update", id: w.id, set: undo as never }];
    }

    case "setProps": {
      const w = widget(layout, op.id);
      const props = op.props ?? {};
      checkProps(w, Object.fromEntries(Object.entries(props).filter(([, v]) => v !== null)));
      const undo: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(props)) {
        undo[k] = k in w.props ? clone(w.props[k]) : null;
        if (v === null || v === undefined) delete w.props[k];
        else w.props[k] = clone(v);
      }
      return [{ op: "setProps", id: w.id, props: undo }];
    }

    case "setScript": {
      const w = widget(layout, op.id);
      checkScript(w, op.script, op.binding ?? null);
      const old = w.scripts[op.script];
      if (op.binding) w.scripts[op.script] = clone(op.binding);
      else delete w.scripts[op.script];
      return [{ op: "setScript", id: w.id, script: op.script, binding: old ? clone(old) : null }];
    }

    case "remove": {
      const w = widget(layout, op.id);
      if (w.id === layout.root) fail("The root can't be removed.");
      const ids = subtree(layout, w.id);
      const going = new Set(ids);
      const parent = layout.widgets[w.parent!];
      const index = parent.children.indexOf(w.id);
      const reanchor = unhook(layout, going);
      // the inverse: add them back, parents first, then the anchors as they were
      const adds: Op[] = ids.map((id) => {
        const x = layout.widgets[id];
        const { children: _c, ...rest } = clone(x);
        const p = layout.widgets[x.parent!];
        return { op: "add", widget: rest, index: p.children.indexOf(id) } as Op;
      });
      parent.children.splice(index, 1);
      for (const id of ids) delete layout.widgets[id];
      // the states forget them (the inverse puts the states back as they were)
      const undoStates: Op[] = [];
      if ((layout.states ?? []).some((st) => ids.some((id) => st.show?.includes(id) || st.hide?.includes(id) || (st.props && id in st.props)))) {
        undoStates.push({ op: "setLayout", set: { states: clone(layout.states!) } });
        for (const st of layout.states!) {
          for (const k of ["show", "hide"] as const) if (st[k]) st[k] = st[k]!.filter((x) => !going.has(x));
          if (st.props) for (const id of ids) delete st.props[id];
        }
      }
      return [...adds, ...reanchor, ...undoStates];
    }

    case "reparent": {
      const w = widget(layout, op.id);
      if (w.id === layout.root) fail("The root can't be moved into another widget.");
      const to = widget(layout, op.parent);
      if (!CATALOG[to.type].canHaveChildren) fail(`${to.type} "${to.id}" can't hold widgets.`);
      if (isUnder(layout, to.id, w.id)) fail(`"${w.id}" can't go into itself or a widget under it.`);
      const from = layout.widgets[w.parent!];
      const oldIndex = from.children.indexOf(w.id);
      from.children.splice(oldIndex, 1);
      to.children.splice(clampIndex(op.index, to.children.length), 0, w.id);
      w.parent = to.id;
      return [{ op: "reparent", id: w.id, parent: from.id, index: oldIndex }];
    }

    case "reorder": {
      const w = widget(layout, op.id);
      if (!w.parent) fail("The root has no siblings to reorder among.");
      const p = layout.widgets[w.parent as string];
      const old = p.children.indexOf(w.id);
      p.children.splice(old, 1);
      p.children.splice(clampIndex(op.index, p.children.length), 0, w.id);
      return [{ op: "reorder", id: w.id, index: old }];
    }

    case "rename": {
      const w = widget(layout, op.id);
      const to = op.to;
      if (to === w.id) return [];
      if (!isIdentifier(to)) fail(`The id "${to}" isn't a Lua identifier (letters, digits, _; not a keyword).`);
      if (layout.widgets[to]) fail(`The id "${to}" is taken.`);
      const from = w.id;
      // keep the key order of the widgets table (the file stays tidy)
      const widgets: Record<string, Widget> = {};
      for (const [k, v] of Object.entries(layout.widgets)) widgets[k === from ? to : k] = v;
      layout.widgets = widgets;
      w.id = to;
      if (layout.root === from) layout.root = to;
      for (const x of Object.values(layout.widgets)) {
        if (x.parent === from) x.parent = to;
        x.children = x.children.map((c) => (c === from ? to : c));
        for (const a of x.anchors) if (a.relativeTo === from) a.relativeTo = to;
      }
      for (const st of layout.states ?? []) {
        for (const k of ["show", "hide"] as const) if (st[k]) st[k] = st[k]!.map((x) => (x === from ? to : x));
        if (st.props && from in st.props) {
          const props: Record<string, Record<string, unknown>> = {};
          for (const [k, v] of Object.entries(st.props)) props[k === from ? to : k] = v;
          st.props = props;
        }
      }
      return [{ op: "rename", id: to, to: from }];
    }

    case "setLayout": {
      const set = (op.set ?? {}) as Record<string, unknown>;
      const undo: Record<string, unknown> = {};
      const record = layout as unknown as Record<string, unknown>;
      for (const k of Object.keys(set)) {
        if (!["name", "addon", "handlers", "screen", "states", "startState"].includes(k))
          fail(`setLayout can't set "${k}" (it sets name, addon, handlers, screen, states, startState).`);
      }
      if ("name" in set && !isIdentifier(set.name)) fail(`The layout name "${String(set.name)}" isn't a Lua identifier.`);
      if ("handlers" in set && set.handlers != null && !isIdentifier(set.handlers))
        fail(`The handlers table name "${String(set.handlers)}" isn't a Lua identifier.`);
      if ("states" in set && set.states != null && !Array.isArray(set.states)) fail("states must be a list of { name, show?, hide?, props? }.");
      if ("screen" in set && set.screen != null) {
        const s = set.screen as { w: number; h: number };
        if (!(s.w > 0 && s.h > 0)) fail("The screen needs a width and a height above 0.");
      }
      for (const [k, v] of Object.entries(set)) {
        undo[k] = record[k] === undefined ? null : clone(record[k]);
        if (v === null || v === undefined) {
          if (k === "name") fail("A layout needs a name.");
          delete record[k];
        } else record[k] = clone(v);
      }
      return [{ op: "setLayout", set: undo as never }];
    }

    default:
      return fail(`Unknown op "${(op as { op?: string }).op}". Ops: add, update, setProps, setScript, remove, reparent, reorder, rename, setLayout.`);
  }
}

function clampIndex(i: number | undefined, len: number): number {
  if (i === undefined || i === null || !Number.isFinite(i)) return len;
  return Math.max(0, Math.min(len, Math.floor(i)));
}

/** One op applied; the layout given stays as it was. */
export function applyOp(layout: Layout, op: Op): { layout: Layout; inverse: Op[] } {
  const next = clone(layout);
  const inverse = applyInPlace(next, op);
  return { layout: next, inverse };
}

/** Ops applied in order (all or none); the inverse undoes all of them. */
export function applyOps(layout: Layout, ops: Op[]): { layout: Layout; inverse: Op[] } {
  const next = clone(layout);
  const undo: Op[][] = [];
  ops.forEach((op, i) => {
    try {
      undo.push(applyInPlace(next, op));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      throw new OpError(ops.length > 1 ? `Op ${i + 1} (${(op as { op?: string })?.op}): ${msg}` : msg);
    }
  });
  return { layout: next, inverse: undo.reverse().flat() };
}
