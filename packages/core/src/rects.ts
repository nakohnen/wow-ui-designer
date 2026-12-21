// The anchor maths: every widget's rectangle on the simulated screen, by
// the game's rules.
//
// - Each anchor puts one of the widget's points (TOPLEFT, ..., CENTER) on a
//   point of another widget (its parent by default), moved by x (right) and
//   y (UP, as in the game).
// - Per axis, each point fixes what it names: TOPLEFT the left and the top
//   edge, RIGHT the right edge and the vertical centre, CENTER both centres.
//   Both edges of an axis fixed: the widget stretches between them and its
//   size doesn't count. One edge fixed: that edge and the size place it; a
//   centre fixed on the same axis is then ignored, as in the game (so
//   TOPLEFT + RIGHT keeps the top where TOPLEFT puts it and takes the
//   height from the size or the text; AH Broadcast's lines show it). Only
//   the centre: the size around it.
// - No anchors at all: centred in the parent. A Tabs widget's page (a child
//   Frame) without anchors fills the area under the tab row; a GameTab's
//   page fills its game frame's content region.
// - Game frames: a GameTab sits in its game frame's tab row, after the
//   game's own tabs; a ResizeGrip without anchors at its parent's bottom
//   right; an anchor with a region hangs on that part of the game frame;
//   a GameTab's children sit on the game frame ("$parent" is the frame).
// - A Text (or a Money) without a width takes its text's width; its height is its lines'.
// - An anchor point given twice counts once (the last, as SetPoint replaces it).
//
// Rectangles are absolute, origin at the screen's top left, y down.

import type { Anchor, Layout, Point, Rect, Widget } from "./types.js";
import { GRIP_INSET, defaultSizeOf, isTextLike, prop, tabRowHeight } from "./catalog.js";
import { formatMoney } from "./money.js";
import { fontStyle, lineHeight, measureText, plainText, wrapText } from "./font.js";
import { afterGameTabs, contentRect, gameTabWidth, regionRect, solveAxis } from "./gameFrames.js";
import { gameInfo } from "./gameInfo.js";
import { anchorTarget, placeParent, screenOf } from "./model.js";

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

/** What a Text or a Money shows (with the game's escape codes). */
export function shownText(w: Widget): string {
  if (w.type === "Money") {
    const coins = prop<string>(w, "coins") === "icons" ? "icons" : "letters";
    return formatMoney(Number(prop(w, "money")) || 0, { coins, short: prop<boolean>(w, "short") === true });
  }
  return String(prop(w, "text") ?? "");
}

/** The size of a Text (or Money) from its text: its widest line, and its lines' height. */
export function textSize(w: Widget, width?: number): { w: number; h: number } {
  const text = shownText(w);
  const style = fontStyle(prop(w, "font"));
  const lh = lineHeight(style.size);
  if (width === undefined) {
    const lines = plainText(text).split("\n");
    return { w: Math.max(0, ...lines.map((l) => measureText(l, style.size))), h: lines.length * lh };
  }
  const wrap = w.type === "Text" && prop<boolean>(w, "wordWrap") !== false;
  const lines = wrap ? wrapText(text, style.size, width) : [text];
  return { w: width, h: Math.max(1, lines.length) * lh };
}

/** A GameTab's width: its size, else as wide as the game's tabs make it for its text. */
export function tabWidthOf(w: Widget): number {
  return w.size?.w ?? gameTabWidth(String(prop(w, "text") ?? ""));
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

    const pp = placeParent(layout, w);
    const parentId = pp && layout.widgets[pp] ? pp : null;
    const parentRect = () => target(id, parentId) ?? screenRect;
    const def = defaultSizeOf(w);
    let r: Rect;
    let sx = false, sy = false;

    const parent = w.parent ? layout.widgets[w.parent] : undefined;
    const anchors = effectiveAnchors(w.anchors);
    if (anchors.length === 0 && parent?.type === "Tabs" && w.type === "Frame") {
      // a Tabs page: fills the area under the tab row
      const pr = parentRect();
      const th = tabRowHeight(parent);
      r = { x: pr.x, y: pr.y + th, w: pr.w, h: Math.max(0, pr.h - th) };
      sx = sy = true;
    } else if (anchors.length === 0 && parent?.type === "GameTab" && w.type === "Frame" && parentId && layout.widgets[parentId].type === "GameFrame") {
      // a GameTab's page: fills the game frame's content region
      r = contentRect(gameInfo(layout.widgets[parentId]).spec, parentRect());
      sx = sy = true;
    } else if (w.type === "GameTab" && parent?.type === "GameFrame") {
      // in the tab row, after the game's tabs and the GameTabs before it
      const pr = parentRect();
      const at = afterGameTabs(gameInfo(parent).spec, pr);
      let x = at.x;
      const gap = gameInfo(parent).spec?.tabGap ?? 3;
      for (const c of parent.children) {
        if (c === id) break;
        const cw = layout.widgets[c];
        if (cw?.type === "GameTab") x += tabWidthOf(cw) + gap;
      }
      r = { x, y: at.y, w: tabWidthOf(w), h: w.size?.h ?? def.h };
    } else if (anchors.length === 0 && w.type === "ResizeGrip" && parentId) {
      // at the parent's bottom right, a little in
      const pr = parentRect();
      const gw = w.size?.w ?? def.w, gh = w.size?.h ?? def.h;
      r = { x: pr.x + pr.w - GRIP_INSET - gw, y: pr.y + pr.h - GRIP_INSET - gh, w: gw, h: gh };
    } else {
      // where each anchor puts a point of this widget, per axis
      const hx: { f: number; v: number }[] = [];
      const vy: { f: number; v: number }[] = [];
      for (const a of anchors) {
        const tid = a.relativeTo === "UIParent" ? null : anchorTarget(w, a.relativeTo, layout);
        let tr = a.relativeTo === "UIParent" ? screenRect : target(id, tid);
        if (!tr) continue;
        if (a.region && tid && layout.widgets[tid]?.type === "GameFrame") {
          tr = regionRect(gameInfo(layout.widgets[tid]).spec, a.region, tr) ?? tr;
        }
        const at = pointOf(tr, a.relativePoint ?? a.point);
        const { fx, fy } = pointFractions(a.point);
        hx.push({ f: fx, v: at.x + (a.x ?? 0) });
        vy.push({ f: fy, v: at.y - (a.y ?? 0) });
      }
      // the sizes the anchors don't fix
      const ownW = () => (w.size?.w !== undefined ? w.size.w : isTextLike(w.type) ? textSize(w).w : def.w);
      const xs = solveAxis(hx, 0);
      sx = !!xs?.stretched;
      const width = sx ? xs!.size : ownW();
      const ownH = () =>
        w.size?.h !== undefined ? w.size.h : isTextLike(w.type) ? textSize(w, sx || w.size?.w !== undefined ? width : undefined).h : def.h;
      const ys = solveAxis(vy, 0);
      sy = !!ys?.stretched;
      const height = sy ? ys!.size : ownH();

      let x: number, y: number;
      if (hx.length === 0 && vy.length === 0) {
        // no (working) anchors: centred in the parent
        const pr = parentRect();
        x = pr.x + (pr.w - width) / 2;
        y = pr.y + (pr.h - height) / 2;
      } else {
        x = solveAxis(hx, width)?.pos ?? 0;
        y = solveAxis(vy, height)?.pos ?? 0;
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

/**
 * The rectangle an anchor of widget `id` hangs on: the widget it names (or
 * "$parent": its parent; a GameTab's children: the game frame), a game
 * frame's region, or the screen.
 */
export function anchorTargetRect(layout: Layout, rects: Record<string, Rect>, id: string, a: Anchor): Rect {
  const s = screenOf(layout);
  const screen = { x: 0, y: 0, w: s.w, h: s.h };
  const w = layout.widgets[id];
  if (!w || a.relativeTo === "UIParent") return screen;
  const tid = anchorTarget(w, a.relativeTo, layout);
  const tr = tid ? rects[tid] : undefined;
  if (!tr) return screen;
  const t = layout.widgets[tid!];
  if (a.region && t?.type === "GameFrame") return regionRect(gameInfo(t).spec, a.region, tr) ?? tr;
  return tr;
}
