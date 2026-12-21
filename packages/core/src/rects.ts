// The anchor maths: every widget's rectangle on the simulated screen, by
// the game's rules.
//
// - Each anchor puts one of the widget's points (TOPLEFT, ..., CENTER) on a
//   point of another widget (its parent by default), moved by x (right) and
//   y (UP, as in the game).
// - Per axis: two anchors on different points of that axis (LEFT and RIGHT,
//   TOP and BOTTOM, or with the centre) stretch the widget between them and
//   override its size; otherwise the size (or the type's default) applies.
// - No anchors at all: centred in the parent. A Tabs widget's page (a child
//   Frame) without anchors fills the area under the tab row.
// - A Text without a width takes its text's width; its height is its lines'.
// - An anchor point given twice counts once (the last, as SetPoint replaces it).
//
// Rectangles are absolute, origin at the screen's top left, y down.

import type { Anchor, Layout, Point, Rect, Widget } from "./types.js";
import { CATALOG, TAB_ROW_HEIGHT, prop } from "./catalog.js";
import { fontStyle, lineHeight, measureText, plainText, wrapText } from "./font.js";
import { anchorTarget, screenOf } from "./model.js";

/** Where a point is along each axis: 0 left/top, 0.5 centre, 1 right/bottom. */
export function pointFractions(p: Point): { fx: number; fy: number } {
  const fx = p.endsWith("LEFT") ? 0 : p.endsWith("RIGHT") ? 1 : 0.5;
  const fy = p.startsWith("TOP") ? 0 : p.startsWith("BOTTOM") ? 1 : 0.5;
  return { fx, fy };
}

export function pointOf(r: Rect, p: Point): { x: number; y: number } {
  const { fx, fy } = pointFractions(p);
  return { x: r.x + fx * r.w, y: r.y + fy * r.h };
}

export interface RectDetails {
  rects: Record<string, Rect>;
  /** Widgets whose width (x) or height (y) comes from two anchors. */
  stretched: Record<string, { x: boolean; y: boolean }>;
  /** Anchor cycles found: each as the widgets in it, in order. */
  cycles: string[][];
  /** Anchors to widgets that don't exist: [widget, target]. */
  unknown: [string, string][];
}

/** The size of a Text from its text: its widest line, and its lines' height. */
export function textSize(w: Widget, width?: number): { w: number; h: number } {
  const text = String(prop(w, "text") ?? "");
  const style = fontStyle(prop(w, "font"));
  const lh = lineHeight(style.size);
  if (width === undefined) {
    const lines = plainText(text).split("\n");
    return { w: Math.max(0, ...lines.map((l) => measureText(l, style.size))), h: lines.length * lh };
  }
  const wrap = prop<boolean>(w, "wordWrap") !== false;
  const lines = wrap ? wrapText(text, style.size, width) : [text];
  return { w: width, h: Math.max(1, lines.length) * lh };
}

/** The anchors that count: an anchor point given twice counts once (the last). */
export function effectiveAnchors(anchors: Anchor[] | undefined): Anchor[] {
  const byPoint = new Map<string, Anchor>();
  for (const a of anchors ?? []) {
    byPoint.delete(a.point);
    byPoint.set(a.point, a);
  }
  return [...byPoint.values()];
}

export function computeRectsDetailed(layout: Layout): RectDetails {
  const screen = screenOf(layout);
  const screenRect: Rect = { x: 0, y: 0, w: screen.w, h: screen.h };
  const rects: Record<string, Rect> = {};
  const stretched: Record<string, { x: boolean; y: boolean }> = {};
  const cycles: string[][] = [];
  const unknown: [string, string][] = [];
  const state = new Map<string, 1 | 2>(); // 1: being worked out, 2: done
  const stack: string[] = [];

  // The rectangle of a widget something hangs on (null: the screen); null back if it's in a cycle.
  const target = (from: string, id: string | null): Rect | null => {
    if (id === null) return screenRect;
    if (!layout.widgets[id]) {
      unknown.push([from, id]);
      return null;
    }
    if (state.get(id) === 1) {
      const start = stack.indexOf(id);
      cycles.push(stack.slice(start));
      return null;
    }
    return compute(id);
  };

  const compute = (id: string): Rect => {
    if (state.get(id) === 2) return rects[id];
    const w = layout.widgets[id];
    state.set(id, 1);
    stack.push(id);

    const parentId = w.parent && layout.widgets[w.parent] ? w.parent : null;
    const parentRect = () => target(id, parentId) ?? screenRect;
    const def = CATALOG[w.type]?.defaultSize ?? { w: 100, h: 100 };
    let r: Rect;
    let sx = false, sy = false;

    const parent = parentId ? layout.widgets[parentId] : undefined;
    const anchors = effectiveAnchors(w.anchors);
    if (anchors.length === 0 && parent?.type === "Tabs" && w.type === "Frame") {
      // a Tabs page: fills the area under the tab row
      const pr = parentRect();
      r = { x: pr.x, y: pr.y + TAB_ROW_HEIGHT, w: pr.w, h: Math.max(0, pr.h - TAB_ROW_HEIGHT) };
      sx = sy = true;
    } else {
      // where each anchor puts a point of this widget, per axis
      const hx: { f: number; v: number }[] = [];
      const vy: { f: number; v: number }[] = [];
      for (const a of anchors) {
        const tr = a.relativeTo === "UIParent" ? screenRect : target(id, anchorTarget(w, a.relativeTo));
        if (!tr) continue;
        const at = pointOf(tr, a.relativePoint ?? a.point);
        const { fx, fy } = pointFractions(a.point);
        hx.push({ f: fx, v: at.x + (a.x ?? 0) });
        vy.push({ f: fy, v: at.y - (a.y ?? 0) });
      }
      // two different points on an axis stretch it
      const solve = (cs: { f: number; v: number }[]) => {
        if (cs.length < 2) return null;
        const a = cs[0];
        const b = [...cs].reverse().find((c) => c.f !== a.f);
        if (!b) return null;
        const size = Math.max(0, (b.v - a.v) / (b.f - a.f));
        return { pos: a.v - a.f * size, size };
      };
      const sxr = solve(hx);
      const syr = solve(vy);
      sx = !!sxr;
      sy = !!syr;

      let width: number, height: number;
      if (sxr) width = sxr.size;
      else if (w.size?.w !== undefined) width = w.size.w;
      else if (w.type === "Text") width = textSize(w).w;
      else width = def.w;
      if (syr) height = syr.size;
      else if (w.size?.h !== undefined) height = w.size.h;
      else if (w.type === "Text") height = textSize(w, sxr || w.size?.w !== undefined ? width : undefined).h;
      else height = def.h;

      let x: number, y: number;
      if (anchors.length === 0 || (hx.length === 0 && vy.length === 0)) {
        // no (working) anchors: centred in the parent
        const pr = parentRect();
        x = pr.x + (pr.w - width) / 2;
        y = pr.y + (pr.h - height) / 2;
      } else {
        x = sxr ? sxr.pos : hx.length ? hx[hx.length - 1].v - hx[hx.length - 1].f * width : 0;
        y = syr ? syr.pos : vy.length ? vy[vy.length - 1].v - vy[vy.length - 1].f * height : 0;
      }
      r = { x, y, w: width, h: height };
    }

    rects[id] = r;
    stretched[id] = { x: sx, y: sy };
    state.set(id, 2);
    stack.pop();
    return r;
  };

  for (const id of Object.keys(layout.widgets)) compute(id);
  return { rects, stretched, cycles, unknown };
}

/** Every widget's rectangle on the simulated screen (top left origin, y down). */
export function computeRects(layout: Layout): Record<string, Rect> {
  return computeRectsDetailed(layout).rects;
}
