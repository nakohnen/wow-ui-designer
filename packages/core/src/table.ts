// A Table's geometry and the editor's sample rows. The drawing and the
// generated Lua (its MakeTable helper) place the headings, the rows, the
// cells and the scroll bar the same way:
//
// - the headings fill the top headerHeight; the rows start under them;
// - the scroll bar sits at the right, beside the rows (SCROLLBAR_WIDTH wide,
//   2 apart), and the rows and the headings are as wide as what's left;
// - fixed columns get their width; the others share the rest equally;
// - a cell's text is inset 4 on both sides; an icon is min(rowHeight - 2, 16)
//   square; an item's name starts 4 after its icon.

import { type ColumnInfo, SCROLLBAR_WIDTH, TABLE_HEADER_HEIGHT, prop, tableColumns } from "./catalog.js";
import type { Rect, Widget } from "./types.js";

/** The gap between the rows and the scroll bar. */
export const TABLE_BAR_GAP = 2;
/** A cell's text inset, left and right. */
export const CELL_PAD = 4;

export interface ColumnPlace extends ColumnInfo {
  /** From the table's left edge. */
  x: number;
  w: number;
}

/** The columns' x and width in a row of `inner` width. */
export function placeColumns(cols: ColumnInfo[], inner: number): ColumnPlace[] {
  let fixed = 0, flex = 0;
  for (const c of cols) if (c.width > 0) fixed += c.width; else flex++;
  const flexW = flex > 0 ? Math.max(0, (inner - fixed) / flex) : 0;
  let x = 0;
  return cols.map((c) => {
    const w = c.width > 0 ? c.width : flexW;
    const out = { ...c, x, w };
    x += w;
    return out;
  });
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
  const inner = Math.max(0, r.w - SCROLLBAR_WIDTH - TABLE_BAR_GAP);
  const rows = { x: r.x, y: r.y + hh, w: inner, h: Math.max(0, r.h - hh) };
  return {
    header: { x: r.x, y: r.y, w: inner, h: hh },
    rows,
    bar: { x: r.x + r.w - SCROLLBAR_WIDTH, y: rows.y, w: SCROLLBAR_WIDTH, h: rows.h },
    rowHeight: rh,
    visible: Math.max(0, Math.floor(rows.h / rh + 1e-6)),
    columns: placeColumns(tableColumns(w), inner),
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
export function sampleCell(c: ColumnInfo, i: number): string {
  if (c.sample && c.sample.length) return c.sample[i % c.sample.length];
  switch (c.kind) {
    case "item": return ITEMS[i % ITEMS.length];
    case "money": return String(MONEY[i % MONEY.length]);
    case "icon": return "Interface\\Icons\\INV_Misc_QuestionMark";
  }
  return c.justify === "RIGHT" ? NUMBERS[i % NUMBERS.length] : TEXTS[i % TEXTS.length];
}

