// A Table's geometry and the editor's sample rows. The drawing and the
// generated Lua (its MakeTable helper) place the headings, the rows, the
// cells and the scroll bar the same way:
//
// - the headings fill the top headerHeight; the rows start under them;
// - the scroll bar sits at the right edge, beside the rows (SCROLLBAR_WIDTH
//   wide); the rows and the headings end barRoom (default 12) from the right;
// - fit share: fixed columns get their width, the others share the rest
//   equally; fit first (AH Broadcast's TradeUI.Fit): the first column takes
//   what the others leave, down to its minWidth (default half its width),
//   then every column shrinks alike (to 30% at most), widths rounded down;
// - a cell's text is inset 4 on both sides; an icon is min(rowHeight - 2, 16)
//   square; an item's name starts 4 after its icon.

import { BAR_ROOM, type ColumnInfo, SCROLLBAR_WIDTH, TABLE_HEADER_HEIGHT, prop, tableColumns } from "./catalog.js";
import type { Rect, Widget } from "./types.js";

/** A cell's text inset, left and right. */
export const CELL_PAD = 4;

export interface ColumnPlace extends ColumnInfo {
  /** From the table's left edge. */
  x: number;
  w: number;
}

/** The columns' widths for a row of `inner` width, the first one's way (AH Broadcast's TradeUI.Fit). */
function fitFirst(cols: ColumnInfo[], inner: number): number[] {
  if (!cols.length) return [];
  const own = (c: ColumnInfo) => (c.width > 0 ? c.width : c.minWidth);
  let rest = 0;
  for (let i = 1; i < cols.length; i++) rest += own(cols[i]);
  const first = cols[0];
  const min = first.minWidth > 0 ? first.minWidth : first.width / 2;
  if (inner >= rest + min) return [inner - rest, ...cols.slice(1).map(own)];
  const scale = rest + min > 0 ? Math.max(0.3, inner / (rest + min)) : 1;
  return [Math.floor(min * scale), ...cols.slice(1).map((c) => Math.floor(own(c) * scale))];
}

/** The columns' x and width in a row of `inner` width (fit: "share" or "first"). */
export function placeColumns(cols: ColumnInfo[], inner: number, fit = "share"): ColumnPlace[] {
  let widths: number[];
  if (fit === "first") widths = fitFirst(cols, inner);
  else {
    let fixed = 0, flex = 0;
    for (const c of cols) if (c.width > 0) fixed += c.width; else flex++;
    const flexW = flex > 0 ? Math.max(0, (inner - fixed) / flex) : 0;
    widths = cols.map((c) => (c.width > 0 ? c.width : flexW));
  }
  let x = 0;
  return cols.map((c, i) => {
    const w = widths[i];
    const out = { ...c, x, w };
    x += w;
    return out;
  });
}

/** The room a list leaves for its scroll bar at the right (barRoom). */
export function barRoom(w: Widget): number {
  const v = Number(prop(w, "barRoom"));
  return Number.isFinite(v) && v >= 0 ? v : BAR_ROOM;
}

export interface TableGeometry {
  header: Rect;
  rows: Rect;
  bar: Rect;
  rowHeight: number;
  visible: number;
  columns: ColumnPlace[];
}

export function tableRowHeight(w: Widget): number {
  return Math.max(4, Number(prop(w, "rowHeight")) || 18);
}

export function tableHeaderHeight(w: Widget): number {
  const v = Number(prop(w, "headerHeight"));
  return Number.isFinite(v) && v >= 0 ? v : TABLE_HEADER_HEIGHT;
}

export function tableGeometry(w: Widget, r: Rect): TableGeometry {
  const hh = Math.min(tableHeaderHeight(w), r.h);
  const rh = tableRowHeight(w);
  const inner = Math.max(0, r.w - barRoom(w));
  const rows = { x: r.x, y: r.y + hh, w: inner, h: Math.max(0, r.h - hh) };
  const bw = Math.min(SCROLLBAR_WIDTH, r.w);
  return {
    header: { x: r.x, y: r.y, w: inner, h: hh },
    rows,
    bar: { x: r.x + r.w - bw, y: rows.y, w: bw, h: rows.h },
    rowHeight: rh,
    visible: Math.max(0, Math.floor(rows.h / rh + 1e-6)),
    columns: placeColumns(tableColumns(w), inner, String(prop(w, "fit") ?? "share")),
  };
}

/** The size of an icon in a row (cells of kind icon and item, item rows of a ScrollList). */
export function rowIconSize(rowHeight: number): number {
  return Math.max(0, Math.min(rowHeight - 2, 16));
}

// ---------------------------------------------------------------------------
// sample values for the editor's rows

const ITEMS = [
  "Runecloth;1", "Arcanite Bar;2", "Felcloth;3", "Righteous Orb;4", "Light Leather;0",
  "Mageweave Cloth;1", "Thorium Bar;2", "Black Lotus;1", "Elixir of the Mongoose;1", "Essence of Undeath;2",
];
const MONEY = [1234567, 45600, 98, 2500000, 7310, 125000, 3400, 990000, 61, 80500];
const TEXTS = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf", "Hotel", "India", "Juliett"];
const NUMBERS = ["12", "4", "20", "1", "7", "160", "3", "45", "9", "2"];

/** The value a column shows in the editor's sample row i (as the game's text, or "Name;quality" for an item, or a texture path for an icon). */
export function sampleCell(c: ColumnInfo, i: number, cycle = true): string {
  if (c.sample && c.sample.length) return cycle || i < c.sample.length ? c.sample[i % c.sample.length] : "";
  switch (c.kind) {
    case "item": return ITEMS[i % ITEMS.length];
    case "money": return String(MONEY[i % MONEY.length]);
    case "icon": return "Interface\\Icons\\INV_Misc_QuestionMark";
  }
  return c.justify === "RIGHT" ? NUMBERS[i % NUMBERS.length] : TEXTS[i % TEXTS.length];
}


/**
 * How many sample rows the editor draws in a list (sampleRows): "fill" every
 * row that fits; a number that many (at most what fits); "samples" as many
 * as the samples (a Table's longest column sample, a ScrollList's items).
 * `samples`: that count (undefined: there are none, so fill).
 */
export function sampleRowCount(w: Widget, visible: number, samples: number | undefined): { count: number; cycle: boolean } {
  const v = prop<unknown>(w, "sampleRows");
  if (typeof v === "number" && Number.isFinite(v)) return { count: Math.max(0, Math.min(visible, Math.floor(v))), cycle: true };
  if (v === "samples" && samples !== undefined) return { count: Math.min(visible, samples), cycle: false };
  return { count: visible, cycle: true };
}

/** The longest column sample of a Table (undefined: no column has one). */
export function longestSample(cols: ColumnInfo[]): number | undefined {
  let n: number | undefined;
  for (const c of cols) if (c.sample && c.sample.length) n = Math.max(n ?? 0, c.sample.length);
  return n;
}
