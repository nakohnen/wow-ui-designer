// Small helpers over the layout model: new layouts, new ids, names, walking the tree.

import type { Layout, Point, Widget, WidgetType } from "./types.js";
import { CATALOG } from "./catalog.js";

export const POINTS: Point[] = ["TOPLEFT", "TOP", "TOPRIGHT", "LEFT", "CENTER", "RIGHT", "BOTTOMLEFT", "BOTTOM", "BOTTOMRIGHT"];

/** The default simulated screen: the game's UIParent at UI scale 1 on a 16:9 screen. */
export const DEFAULT_SCREEN = { w: 1366, h: 768 };

const LUA_KEYWORDS = new Set([
  "and", "break", "do", "else", "elseif", "end", "false", "for", "function", "if", "in",
  "local", "nil", "not", "or", "repeat", "return", "then", "true", "until", "while",
]);

/** A Lua identifier (and not a keyword). */
export function isIdentifier(s: unknown): s is string {
  return typeof s === "string" && /^[A-Za-z_][A-Za-z0-9_]*$/.test(s) && !LUA_KEYWORDS.has(s);
}

export function screenOf(layout: Layout): { w: number; h: number } {
  const s = layout.screen;
  return s && s.w > 0 && s.h > 0 ? s : DEFAULT_SCREEN;
}

/** A new layout: a root Window, 400x300, centred on the screen. */
export function newLayout(name: string, opts?: { screen?: { w: number; h: number } }): Layout {
  const root: Widget = {
    id: "window",
    type: "Window",
    children: [],
    anchors: [],
    size: { w: CATALOG.Window.defaultSize.w, h: CATALOG.Window.defaultSize.h },
    props: { title: name },
    scripts: {},
  };
  const layout: Layout = { version: 1, name, root: root.id, widgets: { [root.id]: root } };
  if (opts?.screen) layout.screen = { w: opts.screen.w, h: opts.screen.h };
  return layout;
}

/** The type's name with a small first letter: "ScrollList" -> "scrollList". */
export function idStem(type: WidgetType | string): string {
  return type.charAt(0).toLowerCase() + type.slice(1);
}

/** A free id for a new widget of a type: "button1", "button2", ... */
export function newId(layout: Layout, type: WidgetType): string {
  const stem = idStem(type);
  for (let n = 1; ; n++) {
    const id = stem + n;
    if (!layout.widgets[id]) return id;
  }
}

/** The widget and everything under it, parents before children (drawing order). */
export function subtree(layout: Layout, id: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const walk = (wid: string) => {
    const w = layout.widgets[wid];
    if (!w || seen.has(wid)) return;
    seen.add(wid);
    out.push(wid);
    for (const c of w.children ?? []) walk(c);
  };
  walk(id);
  return out;
}

/** Every widget in drawing order (the root first, then depth first). */
export function treeOrder(layout: Layout): string[] {
  return subtree(layout, layout.root);
}

/** Whether `id` is `ancestor` or under it. */
export function isUnder(layout: Layout, id: string, ancestor: string): boolean {
  let cur: string | undefined = id;
  const seen = new Set<string>();
  while (cur && !seen.has(cur)) {
    if (cur === ancestor) return true;
    seen.add(cur);
    cur = layout.widgets[cur]?.parent;
  }
  return false;
}

/** The widget an anchor hangs on: its relativeTo, else the parent (null: the screen). */
export function anchorTarget(w: Widget, relativeTo: string | undefined): string | null {
  if (relativeTo === undefined || relativeTo === "$parent" || relativeTo === "") return w.parent ?? null;
  return relativeTo;
}

export function clone<T>(v: T): T {
  return v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T);
}
