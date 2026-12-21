// Screen geometry for the canvas: anchor points on rectangles, turning a
// rectangle the user dragged into WoW anchors and sizes, and snapping.
// Screen coordinates have their origin at the top left with y down; WoW
// offsets have y up. Everything here is pure and works on plain data.
import { DEFAULT_SCREEN, anchorTargetRect as coreAnchorTargetRect, type Anchor, type Layout, type Point, type Rect } from "@wow-ui-designer/core";

export const POINTS: Point[] = [
  "TOPLEFT", "TOP", "TOPRIGHT",
  "LEFT", "CENTER", "RIGHT",
  "BOTTOMLEFT", "BOTTOM", "BOTTOMRIGHT",
];

/** -1 for the left side, 0 for the middle, 1 for the right side. */
export function hSide(p: Point): -1 | 0 | 1 {
  return p.endsWith("LEFT") ? -1 : p.endsWith("RIGHT") ? 1 : 0;
}

/** -1 for the top, 0 for the middle, 1 for the bottom (screen order). */
export function vSide(p: Point): -1 | 0 | 1 {
  return p.startsWith("TOP") ? -1 : p.startsWith("BOTTOM") ? 1 : 0;
}

/** Where a named point of a rectangle is on the screen. */
export function pointPos(r: Rect, p: Point): { x: number; y: number } {
  return {
    x: r.x + (r.w * (hSide(p) + 1)) / 2,
    y: r.y + (r.h * (vSide(p) + 1)) / 2,
  };
}

/** The named point of `r` closest to (x, y). */
export function nearestPoint(r: Rect, x: number, y: number): Point {
  let best: Point = "CENTER";
  let bestD = Infinity;
  for (const p of POINTS) {
    const q = pointPos(r, p);
    const d = (q.x - x) ** 2 + (q.y - y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

export function screenOf(layout: Layout): { w: number; h: number } {
  const s = layout.screen;
  return s && s.w > 0 && s.h > 0 ? s : DEFAULT_SCREEN;
}

/**
 * The rectangle an anchor of widget `id` is relative to (the core decides:
 * "$parent" of a GameTab's child is the game frame; a region is that part
 * of a game frame; UIParent is the screen).
 */
export function anchorTargetRect(layout: Layout, rects: Record<string, Rect>, id: string, a: Anchor): Rect {
  return coreAnchorTargetRect(layout, rects, id, a);
}

/** Rounds to whole WoW units and turns -0 into 0. */
export function tidy(n: number): number {
  const r = Math.round(n);
  return r === 0 ? 0 : r;
}

/**
 * Whether the anchors fix the width (or the height) without a size: as in
 * the game, only when they fix both edges of that axis (a centre point
 * doesn't stretch).
 */
export function stretches(anchors: Anchor[]): { w: boolean; h: boolean } {
  const hs = new Set(anchors.map((a) => hSide(a.point)));
  const vs = new Set(anchors.map((a) => vSide(a.point)));
  return { w: hs.has(-1) && hs.has(1), h: vs.has(-1) && vs.has(1) };
}

/** The offsets that put `point` of `rect` where the anchor wants it. */
export function offsetsFor(a: Anchor, rect: Rect, target: Rect): { x: number; y: number } {
  const own = pointPos(rect, a.point);
  const rel = pointPos(target, a.relativePoint ?? a.point);
  return { x: tidy(own.x - rel.x), y: tidy(-(own.y - rel.y)) };
}

/**
 * The anchors and size that place widget `id` at `rect`, keeping its anchor
 * points and what they're relative to. A widget without anchors gets one
 * (CENTER on its parent), so it stays where it was put.
 */
export function placement(
  layout: Layout,
  rects: Record<string, Rect>,
  id: string,
  rect: Rect,
): { anchors: Anchor[]; size: { w?: number; h?: number } } {
  const w = layout.widgets[id];
  const anchors: Anchor[] = w.anchors.length ? w.anchors : [{ point: "CENTER" }];
  const next = anchors.map((a) => {
    const off = offsetsFor(a, rect, anchorTargetRect(layout, rects, id, a));
    return { ...a, x: off.x, y: off.y };
  });
  const st = stretches(next);
  const size: { w?: number; h?: number } = { ...(w.size ?? {}) };
  if (!st.w) size.w = tidy(rect.w);
  if (!st.h) size.h = tidy(rect.h);
  return { anchors: next, size };
}

export type Handle = "tl" | "t" | "tr" | "r" | "br" | "b" | "bl" | "l";
export const HANDLES: Handle[] = ["tl", "t", "tr", "r", "br", "b", "bl", "l"];

/** The rectangle after dragging a resize handle by (dx, dy) screen units. */
export function resizeRect(r: Rect, h: Handle, dx: number, dy: number, min = 4): Rect {
  let left = r.x, top = r.y, right = r.x + r.w, bottom = r.y + r.h;
  if (h.includes("l")) left = Math.min(left + dx, right - min);
  if (h.includes("r")) right = Math.max(right + dx, left + min);
  if (h.includes("t")) top = Math.min(top + dy, bottom - min);
  if (h.includes("b")) bottom = Math.max(bottom + dy, top + min);
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** The screen position of a resize handle. */
export function handlePos(r: Rect, h: Handle): { x: number; y: number } {
  const x = h.includes("l") ? r.x : h.includes("r") ? r.x + r.w : r.x + r.w / 2;
  const y = h.includes("t") ? r.y : h.includes("b") ? r.y + r.h : r.y + r.h / 2;
  return { x, y };
}

export interface Guide {
  axis: "x" | "y";
  /** The line's position on its axis. */
  at: number;
  from: number;
  to: number;
}

export interface SnapTargets {
  xs: { at: number; from: number; to: number }[];
  ys: { at: number; from: number; to: number }[];
}

/** Edges and centres of the given rectangles, as snap lines. */
export function snapTargets(rects: Rect[]): SnapTargets {
  const xs: SnapTargets["xs"] = [];
  const ys: SnapTargets["ys"] = [];
  for (const r of rects) {
    for (const x of [r.x, r.x + r.w / 2, r.x + r.w]) xs.push({ at: x, from: r.y, to: r.y + r.h });
    for (const y of [r.y, r.y + r.h / 2, r.y + r.h]) ys.push({ at: y, from: r.x, to: r.x + r.w });
  }
  return { xs, ys };
}

/**
 * The best correction for edges `values` on one axis: to the nearest
 * snap line within `threshold`, else to the grid. Returns the shift and
 * the line it snapped to (none for the grid).
 */
function snapAxis(
  values: number[],
  lines: { at: number; from: number; to: number }[],
  threshold: number,
  grid: number,
): { d: number; line?: { at: number; from: number; to: number } } {
  let best: { d: number; line?: { at: number; from: number; to: number } } | null = null;
  for (const v of values) {
    for (const l of lines) {
      const d = l.at - v;
      if (Math.abs(d) <= threshold && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, line: l };
    }
  }
  if (best) return best;
  if (grid > 0) {
    let g: number | null = null;
    // Only edges go on the grid, not centres.
    const edges = values.length === 3 ? [values[0], values[2]] : values;
    for (const v of edges) {
      const d = Math.round(v / grid) * grid - v;
      if (Math.abs(d) <= threshold && (g === null || Math.abs(d) < Math.abs(g))) g = d;
    }
    if (g !== null) return { d: g };
  }
  return { d: 0 };
}

/**
 * Snaps a rectangle that's being moved (all edges move) or resized (only the
 * named edges move). Returns the snapped rectangle and guides to draw.
 */
export function snapRect(
  r: Rect,
  targets: SnapTargets,
  opts: { threshold: number; grid: number; handle?: Handle },
): { rect: Rect; guides: Guide[] } {
  const h = opts.handle;
  const left = r.x, right = r.x + r.w, cx = r.x + r.w / 2;
  const top = r.y, bottom = r.y + r.h, cy = r.y + r.h / 2;
  const xVals = !h ? [left, cx, right] : h.includes("l") ? [left] : h.includes("r") ? [right] : [];
  const yVals = !h ? [top, cy, bottom] : h.includes("t") ? [top] : h.includes("b") ? [bottom] : [];
  const sx = xVals.length ? snapAxis(xVals, targets.xs, opts.threshold, opts.grid) : { d: 0 };
  const sy = yVals.length ? snapAxis(yVals, targets.ys, opts.threshold, opts.grid) : { d: 0 };
  let out: Rect;
  if (!h) out = { x: r.x + sx.d, y: r.y + sy.d, w: r.w, h: r.h };
  else {
    out = { ...r };
    if (h.includes("l")) { out.x += sx.d; out.w -= sx.d; }
    if (h.includes("r")) out.w += sx.d;
    if (h.includes("t")) { out.y += sy.d; out.h -= sy.d; }
    if (h.includes("b")) out.h += sy.d;
  }
  const guides: Guide[] = [];
  if (sx.line) {
    guides.push({ axis: "x", at: sx.line.at, from: Math.min(sx.line.from, out.y), to: Math.max(sx.line.to, out.y + out.h) });
  }
  if (sy.line) {
    guides.push({ axis: "y", at: sy.line.at, from: Math.min(sy.line.from, out.x), to: Math.max(sy.line.to, out.x + out.w) });
  }
  return { rect: out, guides };
}
