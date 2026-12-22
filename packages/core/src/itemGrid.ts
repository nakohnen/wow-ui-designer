// An ItemGrid's geometry and the editor's sample items. The drawing and the
// generated Lua (its MakeItemGrid helper) place the slots the same way:
//
// - slots of slotSize, spacing apart, from the grid's top left;
// - as many columns as fit the width less barRoom (at least one), as many
//   rows as fit the height; the scroll bar, SCROLLBAR_WIDTH wide, sits at
//   the right edge, beside the slots;
// - the items fill the slots row by row, then the empty slots; it scrolls by
//   whole rows.

import { ITEM_SLOT_SIZE, ITEM_SLOT_SPACING, SCROLLBAR_WIDTH, prop } from "./catalog.js";
import { parseItemSample, type ItemSample } from "./money.js";
import { barRoom } from "./table.js";
import type { Rect, Widget } from "./types.js";

export interface ItemGridGeometry {
  slotSize: number;
  spacing: number;
  columns: number;
  /** Whole rows that fit. */
  rows: number;
  /** The scroll bar at the right edge. */
  bar: Rect;
  /** Slot i (0 = the top left one shown) of the rows that fit. */
  slot(i: number): Rect;
}

export function itemSlotSize(w: Widget): number {
  const v = Number(prop(w, "slotSize"));
  return Number.isFinite(v) && v >= 8 ? v : ITEM_SLOT_SIZE;
}

export function itemSlotSpacing(w: Widget): number {
  const v = Number(prop(w, "spacing"));
  return Number.isFinite(v) && v >= 0 ? v : ITEM_SLOT_SPACING;
}

export function itemGridGeometry(w: Widget, r: Rect): ItemGridGeometry {
  const size = itemSlotSize(w);
  const sp = itemSlotSpacing(w);
  const step = size + sp;
  const columns = Math.max(1, Math.floor((r.w - barRoom(w) + sp) / step + 1e-6));
  const rows = Math.max(0, Math.floor((r.h + sp) / step + 1e-6));
  const bw = Math.min(SCROLLBAR_WIDTH, r.w);
  return {
    slotSize: size,
    spacing: sp,
    columns,
    rows,
    bar: { x: r.x + r.w - bw, y: r.y, w: bw, h: r.h },
    slot: (i: number) => ({ x: r.x + (i % columns) * step, y: r.y + Math.floor(i / columns) * step, w: size, h: size }),
  };
}

/** Made-up items for the editor's slots ("Name;quality;count;icon"). */
export const SAMPLE_SLOT_ITEMS = [
  "Runecloth;1;20", "Arcanite Bar;2;3", "Felcloth;3;12", "Righteous Orb;4", "Light Leather;0;8",
  "Major Healing Potion;1;5", "Thorium Bar;2;20", "Black Lotus;1", "Elixir of the Mongoose;1;4", "Essence of Undeath;2;2",
];

/** How a slot's item is marked: as an ItemSlot's ghost, arrow and pulse props, or an ItemGrid item's fields. */
export interface SlotMarks {
  /** Faded: desaturated and half see-through (an item that isn't there yet). */
  ghost?: boolean;
  /** A small arrow at the top right; a text: shown left of it (a count). */
  arrow?: string | true;
  /** Where the arrow points: RIGHT (default) or LEFT. */
  arrowDir?: "RIGHT" | "LEFT";
  /** A yellow border that blinks (its alpha pulses). */
  pulse?: boolean;
  /** The small text at the top left. */
  note?: string;
}

export const ARROW_DIRS = ["RIGHT", "LEFT"] as const;

/**
 * A sample slot item: "Name;quality;count;icon;marks", marks a comma list
 * of ghost, pulse, arrow, arrow=TEXT, left (the arrow points left),
 * note=TEXT. Example: "Runecloth;1;20;;arrow=5,pulse".
 */
export function parseSlotSample(s: string): ItemSample & SlotMarks {
  const item: ItemSample & SlotMarks = parseItemSample(s);
  const marks = String(s).split(";")[4] ?? "";
  for (const raw of marks.split(",")) {
    const m = raw.trim();
    const eq = m.indexOf("=");
    const key = (eq >= 0 ? m.slice(0, eq) : m).trim().toLowerCase();
    const value = eq >= 0 ? m.slice(eq + 1).trim() : "";
    if (key === "ghost") item.ghost = true;
    else if (key === "pulse") item.pulse = true;
    else if (key === "arrow") item.arrow = value === "" ? true : value;
    else if (key === "left") item.arrowDir = "LEFT";
    else if (key === "note") item.note = value;
  }
  return item;
}

/** The texture's own name, shortened for an empty slot's label in the editor (UI-PaperDoll-Slot-Head: Head). */
export function emptySlotLabel(texture: unknown): string {
  const name = String(texture ?? "").split(/[\\/]/).pop() ?? "";
  if (/UI-Backpack-EmptySlot|UI-EmptySlot|UI-Slot-Background/i.test(name)) return "";
  return name.replace(/^UI-PaperDoll-Slot-/i, "").replace(/^UI-/i, "");
}
