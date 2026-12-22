// The drawing: a layout as SVG, a plain look-alike of the game's default UI
// (no game art). Dark panels with a gold-brown edge and a title bar for
// windows, red panel buttons with gold text, and the check box, input box,
// tabs, lists, sliders, bars and dropdowns in the same spirit.
//
// Units are the game's: one unit is one pixel at scale 1. Text uses the
// bundled font, embedded in the SVG, and is laid out here (lines, cuts,
// alignment) with the same measurements as the anchor maths, so the
// browser and resvg draw it the same.

import type { Layout, Rect, RenderOptions, Widget } from "./types.js";
import { CATALOG, type ColumnInfo, SCROLLBAR_WIDTH, prop, tabRowHeight } from "./catalog.js";
import { GAME_TAB, contentRect, gameTabRects } from "./gameFrames.js";
import { gameInfo, gameTabsOf, selectedGameTab } from "./gameInfo.js";
import { FONT_BASE64, FONT_FAMILY, type FontStyle, ICON, MISSING_WIDTH, baselineOffset, fontStyle, hasGlyph, lineHeight, measureText, parseRich, truncateText, wrapText } from "./font.js";
import { moneyText, parseItemSample, qualityColor } from "./money.js";
import { CELL_PAD, barRoom, longestSample, rowIconSize, sampleCell, sampleRowCount, tableGeometry } from "./table.js";
import { applyState } from "./states.js";
import { SAMPLE_SLOT_ITEMS, emptySlotLabel, itemGridGeometry, parseSlotSample, type SlotMarks } from "./itemGrid.js";
import { shownText } from "./rects.js";
import { drawnWidgets } from "./hit.js";
import { screenOf } from "./model.js";
import { computeRectsDetailed } from "./rects.js";

export interface SvgOptions extends RenderOptions {
  /** Embed the font in the SVG (default true). The editor may load it once instead (fontFaceCSS) and pass false. */
  embedFont?: boolean;
}

/** The @font-face rule for the bundled font (for a page that draws many SVGs). */
export function fontFaceCSS(): string {
  return `@font-face{font-family:"${FONT_FAMILY}";src:url(data:font/ttf;base64,${FONT_BASE64}) format("truetype");}`;
}

const n = (v: number) => {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? "0" : String(r);
};

export function escapeXml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);
}

/** "#rrggbb" or "#rrggbbaa" -> a fill and an opacity. */
export function parseColor(c: unknown, fallback = "#ffffff"): { hex: string; alpha: number } {
  const s = typeof c === "string" && /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(c) ? c : fallback;
  if (s.length === 9) return { hex: s.slice(0, 7), alpha: parseInt(s.slice(7), 16) / 255 };
  return { hex: s, alpha: 1 };
}

// ---------------------------------------------------------------------------
// shapes

interface Paint {
  fill?: string;
  fillOpacity?: number;
  stroke?: string;
  strokeOpacity?: number;
  strokeWidth?: number;
  rx?: number;
  dash?: string;
}

function paint(p: Paint): string {
  let s = ` fill="${p.fill ?? "none"}"`;
  if (p.fillOpacity !== undefined && p.fillOpacity !== 1) s += ` fill-opacity="${n(p.fillOpacity)}"`;
  if (p.stroke) {
    s += ` stroke="${p.stroke}" stroke-width="${n(p.strokeWidth ?? 1)}"`;
    if (p.strokeOpacity !== undefined && p.strokeOpacity !== 1) s += ` stroke-opacity="${n(p.strokeOpacity)}"`;
    if (p.dash) s += ` stroke-dasharray="${p.dash}"`;
  }
  return s;
}

function rect(x: number, y: number, w: number, h: number, p: Paint): string {
  if (!(w > 0 && h > 0)) return "";
  // strokes sit inside the box
  const sw = p.stroke ? (p.strokeWidth ?? 1) : 0;
  const i = sw / 2;
  const rx = p.rx ? ` rx="${n(p.rx)}"` : "";
  return `<rect x="${n(x + i)}" y="${n(y + i)}" width="${n(Math.max(0, w - sw))}" height="${n(Math.max(0, h - sw))}"${rx}${paint(p)}/>`;
}

function line(x1: number, y1: number, x2: number, y2: number, stroke: string, width = 1, opacity = 1): string {
  const o = opacity !== 1 ? ` stroke-opacity="${n(opacity)}"` : "";
  return `<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke="${stroke}" stroke-width="${n(width)}"${o}/>`;
}

// ---------------------------------------------------------------------------
// text

interface TextBox {
  x: number;
  y: number;
  w?: number; // none: as wide as the text (left aligned at x)
  h?: number; // none: as tall as its lines (from y)
  justifyH?: string;
  justifyV?: string;
  wrap?: boolean; // with a width: wrap (else cut with ...)
  color?: string;
}

function textRun(t: string, x: number, baseline: number, style: FontStyle, color: string): string {
  if (t === "") return "";
  const common = `font-family="${FONT_FAMILY}" font-size="${n(style.size)}"`;
  // spaces a browser would drop (at the ends, or several in a row) as no-break spaces, which are as wide
  const esc = escapeXml(t).replace(/^ +| +$| {2,}/g, (m) => "\u00a0".repeat(m.length));
  let s = "";
  if (style.outline) {
    s += `<text x="${n(x)}" y="${n(baseline)}" ${common} fill="#000000" stroke="#000000" stroke-width="2" stroke-linejoin="round">${esc}</text>`;
  } else if (style.shadow) {
    s += `<text x="${n(x + 1)}" y="${n(baseline + 1)}" ${common} fill="#000000" fill-opacity="0.85">${esc}</text>`;
  }
  s += `<text x="${n(x)}" y="${n(baseline)}" ${common} fill="${color}">${esc}</text>`;
  return s;
}

/**
 * An inline texture (|T...|t) in a size x size box: the coins and the sort
 * arrows as the game shows them, anything else as a small framed box.
 */
function inlineIcon(path: string, x: number, y: number, size: number): string {
  const cx = x + size / 2, cy = y + size / 2;
  const coin = /GoldIcon/i.test(path) ? "#ffd100" : /SilverIcon/i.test(path) ? "#c7c7cf" : /CopperIcon/i.test(path) ? "#eda55f" : "";
  if (coin) return `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(size * 0.32)}" fill="${coin}" stroke="#000000" stroke-opacity="0.6" stroke-width="0.8"/>`;
  const k = size * 0.3;
  if (/Arrow-?Up/i.test(path)) return `<polygon points="${n(cx - k)},${n(cy + k * 0.6)} ${n(cx + k)},${n(cy + k * 0.6)} ${n(cx)},${n(cy - k * 0.7)}" fill="#ffd100"/>`;
  if (/Arrow-?Down/i.test(path)) return `<polygon points="${n(cx - k)},${n(cy - k * 0.6)} ${n(cx + k)},${n(cy - k * 0.6)} ${n(cx)},${n(cy + k * 0.7)}" fill="#ffd100"/>`;
  return iconBox(x + size * 0.1, y + size * 0.1, size * 0.8);
}

/** A texture's placeholder: a framed square (an item's or an icon cell's icon). */
function iconBox(x: number, y: number, size: number, edge = "#6a6a72"): string {
  if (!(size > 0)) return "";
  return rect(x, y, size, size, { fill: "url(#wudIcon)", stroke: edge, rx: 1 }) + rect(x, y, size, size, { fill: "url(#wudHatch)" });
}

/**
 * One laid-out line, coloured by its |c codes: runs of one colour are
 * drawn as text; inline textures and characters the font lacks as shapes.
 */
function richLine(body: string, start: number, rich: ReturnType<typeof parseRich>, iconStart: number, x: number, top: number, baseline: number, style: FontStyle, color: string, ellipsis: boolean): string {
  let out = "";
  let run = "";
  let runColor: string | undefined;
  let rx = x;
  let icon = iconStart;
  const flush = () => {
    if (run) {
      out += textRun(run, rx, baseline, style, runColor ?? color);
      rx += measureText(run, style.size);
    }
    run = "";
  };
  for (let k = 0; k < body.length; k++) {
    const ch = body[k];
    const c = rich.colors[start + k];
    if (ch === ICON) {
      flush();
      out += inlineIcon(rich.icons[icon++] ?? "", rx, top, style.size);
      rx += style.size;
      continue;
    }
    // a surrogate pair stays together
    const full = ch >= "\ud800" && ch <= "\udbff" && k + 1 < body.length ? ch + body[k + 1] : ch;
    if (!hasGlyph(full)) {
      flush();
      const bw = style.size * MISSING_WIDTH;
      out += rect(rx + bw * 0.15, top + style.size * 0.15, bw * 0.7, style.size * 0.7, { fill: c ?? color, fillOpacity: 0.85 });
      rx += bw;
      k += full.length - 1;
      continue;
    }
    if (c !== runColor && run) flush();
    runColor = c;
    run += full;
    k += full.length - 1;
  }
  if (ellipsis) {
    if (run) run += "...";
    else run = "...";
  }
  flush();
  return out;
}

/** Text laid out in a box, as a FontString would be (|c colours, |T textures). */
function drawText(text: string, style: FontStyle, box: TextBox): string {
  const lh = lineHeight(style.size);
  const rich = parseRich(text);
  const plain = rich.plain;
  let lines: string[];
  if (box.w === undefined) lines = plain.split("\n");
  else if (box.wrap) lines = wrapText(plain, style.size, box.w);
  else lines = plain.split("\n").map((l) => truncateText(l, style.size, box.w!));
  if (box.h !== undefined && box.wrap) {
    // as many lines as fit; the last one cut with ...
    const fit = Math.max(1, Math.floor(box.h / lh + 0.01));
    if (lines.length > fit) {
      lines = lines.slice(0, fit);
      lines[fit - 1] = truncateText(lines[fit - 1] + "...", style.size, box.w ?? Infinity);
    }
  }
  const total = lines.length * lh;
  let top = box.y;
  if (box.h !== undefined) {
    if (box.justifyV === "TOP") top = box.y;
    else if (box.justifyV === "BOTTOM") top = box.y + box.h - total;
    else top = box.y + (box.h - total) / 2;
  }
  const color = box.color ?? style.color;
  let out = "";
  let cursor = 0;
  const iconsBefore = (i: number) => {
    let k = 0;
    for (let j = 0; j < i && j < plain.length; j++) if (plain[j] === ICON) k++;
    return k;
  };
  lines.forEach((l, i) => {
    const lw = measureText(l, style.size);
    let x = box.x;
    if (box.w !== undefined) {
      if (box.justifyH === "CENTER") x = box.x + (box.w - lw) / 2;
      else if (box.justifyH === "RIGHT") x = box.x + box.w - lw;
    }
    // where the line is in the text (a cut line ends with "..." the text hasn't)
    let body = l;
    let at = plain.indexOf(body, cursor);
    let ellipsis = false;
    if (at < 0 && l.endsWith("...")) {
      body = l.slice(0, -3);
      ellipsis = true;
      at = plain.indexOf(body, cursor);
    }
    if (at < 0) at = cursor;
    else cursor = at + body.length;
    const lineTop = top + i * lh;
    out += richLine(body, at, rich, iconsBefore(at), x, lineTop, lineTop + baselineOffset(style.size, lh), style, color, ellipsis);
  });
  return out;
}

/** One line centred in a box (cut with ... when too long). */
function centredText(text: string, style: FontStyle, r: Rect, pad = 4, color?: string): string {
  return drawText(text, style, { x: r.x + pad, y: r.y, w: Math.max(0, r.w - pad * 2), h: r.h, justifyH: "CENTER", wrap: false, color });
}

// ---------------------------------------------------------------------------
// the widgets

const GOLD_EDGE = "#8a6d3b";

function drawWindow(w: Widget, r: Rect): string {
  let s = "";
  s += rect(r.x, r.y, r.w, r.h, { fill: "#0e0e12", fillOpacity: 0.96, stroke: GOLD_EDGE, strokeWidth: 2, rx: 6 });
  s += rect(r.x + 2, r.y + 2, r.w - 4, r.h - 4, { stroke: "#d8b46a", strokeOpacity: 0.18, rx: 5 });
  // title bar
  s += rect(r.x + 3, r.y + 3, r.w - 6, 19, { fill: "url(#wudTitle)", rx: 3 });
  s += line(r.x + 3, r.y + 22.5, r.x + r.w - 3, r.y + 22.5, GOLD_EDGE, 1, 0.8);
  // inset
  s += rect(r.x + 6, r.y + 25, r.w - 12, r.h - 31, { fill: "#050507", stroke: "#2f2a20", rx: 2 });
  const close = prop<boolean>(w, "closeButton") !== false;
  const side = close ? 26 : 6;
  s += drawText(String(prop(w, "title") ?? ""), fontStyle("GameFontNormal"), {
    x: r.x + side, y: r.y + 3, w: Math.max(0, r.w - side * 2), h: 19, justifyH: "CENTER", wrap: false,
  });
  if (close) {
    const bx = r.x + r.w - 23, by = r.y + 3;
    s += rect(bx, by, 19, 19, { fill: "url(#wudRed)", stroke: "#c9a24c", rx: 3 });
    s += line(bx + 6, by + 6, bx + 13, by + 13, "#f3dfb0", 2);
    s += line(bx + 13, by + 6, bx + 6, by + 13, "#f3dfb0", 2);
  }
  if (prop<boolean>(w, "resizable")) s += drawGrip(r);
  return s;
}

function drawGrip(r: Rect): string {
  let s = "";
  const x = r.x + r.w - 4, y = r.y + r.h - 4;
  for (const d of [12, 8, 4]) s += line(x - d, y, x, y - d, "#b8a47a", 1.2, 0.9);
  return s;
}

function drawFrame(w: Widget, r: Rect, guides = true): string {
  switch (prop<string>(w, "backdrop")) {
    case "dark":
      return rect(r.x, r.y, r.w, r.h, { fill: "#000000", fillOpacity: 0.6, stroke: "#7a6235" });
    case "inset":
      return rect(r.x, r.y, r.w, r.h, { fill: "#000000", fillOpacity: 0.75, stroke: "#3c3c3c" });
    case "tooltip":
      return rect(r.x, r.y, r.w, r.h, { fill: "#090914", fillOpacity: 0.92, stroke: "#b0b0b0", strokeWidth: 1.5, rx: 4 });
    default:
      // no backdrop: a faint dashed outline, so it can be seen while designing (unless the guides are off)
      return guides ? rect(r.x, r.y, r.w, r.h, { stroke: "#ffffff", strokeOpacity: 0.18, dash: "4 3" }) : "";
  }
}

function drawButton(w: Widget, r: Rect): string {
  const off = prop<boolean>(w, "disabled") === true;
  let s = rect(r.x, r.y, r.w, r.h, { fill: off ? "url(#wudGrey)" : "url(#wudRed)", stroke: off ? "#6a6a6a" : "#b8933f", rx: 3 });
  s += line(r.x + 3, r.y + 1.5, r.x + r.w - 3, r.y + 1.5, "#ffffff", 1, 0.16);
  // selected (LockHighlight): the template's highlight, a warm glow, stays on
  if (prop<boolean>(w, "selected") && !off) s += rect(r.x + 1, r.y + 1, r.w - 2, r.h - 2, { fill: "#ffd76a", fillOpacity: 0.28, stroke: "#ffe8a0", strokeOpacity: 0.7, rx: 3 });
  const style = fontStyle(off ? "GameFontDisable" : "GameFontNormal");
  const text = String(prop(w, "text") ?? "");
  const j = prop<string>(w, "justifyH");
  if (j === "LEFT" || j === "RIGHT") {
    // re-anchored 8 in from both edges: the text has a width now, so it's cut
    s += drawText(text, style, { x: r.x + 8, y: r.y, w: Math.max(0, r.w - 16), h: r.h, justifyH: j, wrap: false });
    return s;
  }
  // the template's text has no width of its own: a long text runs over the edges, it isn't cut
  const tw = measureText(text, style.size);
  s += drawText(text, style, { x: r.x + (r.w - tw) / 2, y: r.y, h: r.h });
  return s;
}

/** Where a check box's label goes (for drawing, and for the picture's bounds). */
export function checkLabelRect(w: Widget, r: Rect): Rect {
  const style = fontStyle(prop(w, "font"));
  const text = String(prop(w, "text") ?? "");
  const tw = measureText(text, style.size);
  return { x: r.x + r.w, y: r.y + r.h / 2 - 1 - lineHeight(style.size) / 2, w: tw, h: lineHeight(style.size) };
}

function drawCheck(w: Widget, r: Rect): string {
  const off = prop<boolean>(w, "disabled") === true;
  const inset = Math.min(r.w, r.h) * 0.17;
  let s = rect(r.x + inset, r.y + inset, r.w - inset * 2, r.h - inset * 2, { fill: "#0b0b0b", stroke: off ? "#555555" : "#8c7a55", rx: 2 });
  if (prop<boolean>(w, "checked")) {
    const pts = [[0.27, 0.5], [0.44, 0.7], [0.76, 0.28]].map(([a, b]) => `${n(r.x + a * r.w)},${n(r.y + b * r.h)}`).join(" ");
    s += `<polyline points="${pts}" fill="none" stroke="${off ? "#888888" : "#ffd100"}" stroke-width="${n(Math.max(2, r.w / 9))}" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  const lr = checkLabelRect(w, r);
  s += drawText(String(prop(w, "text") ?? ""), fontStyle(off ? "GameFontDisable" : prop(w, "font")), { x: lr.x, y: lr.y, h: lr.h });
  return s;
}

function drawEditBox(w: Widget, r: Rect): string {
  const style = fontStyle(prop(w, "font"));
  const text = String(prop(w, "text") ?? "");
  let s = rect(r.x, r.y, r.w, r.h, { fill: "#0a0a0a", fillOpacity: 0.9, stroke: "#5c5c5c", rx: 3 });
  if (prop<boolean>(w, "multiLine")) {
    const bar = 8;
    s += rect(r.x + r.w - bar - 3, r.y + 3, bar, r.h - 6, { fill: "#000000", fillOpacity: 0.5, stroke: "#3a3a3a", rx: 2 });
    s += drawText(text, style, { x: r.x + 6, y: r.y + 4, w: Math.max(0, r.w - bar - 15), h: r.h - 8, justifyV: "TOP", wrap: true });
  } else {
    s += drawText(text, style, { x: r.x + 6, y: r.y, w: Math.max(0, r.w - 12), h: r.h, wrap: false });
  }
  return s;
}

function drawTextWidget(w: Widget, r: Rect, hasWidth: boolean): string {
  const style = fontStyle(prop(w, "font"));
  const c = prop<string>(w, "color");
  const color = c ? parseColor(c, style.color).hex : undefined;
  return drawText(shownText(w), style, {
    x: r.x, y: r.y, w: hasWidth ? r.w : undefined, h: r.h,
    justifyH: prop(w, "justifyH"), justifyV: w.type === "Money" ? "MIDDLE" : prop(w, "justifyV"), wrap: w.type === "Text" && prop<boolean>(w, "wordWrap") !== false, color,
  });
}

function drawTexture(w: Widget, r: Rect): string {
  const tex = prop<string | number>(w, "texture");
  const c = parseColor(prop(w, "color"), "#ffffff40");
  if (tex === "" || tex === undefined || tex === null) return rect(r.x, r.y, r.w, r.h, { fill: c.hex, fillOpacity: c.alpha });
  // a texture file: a placeholder with its name
  let s = rect(r.x, r.y, r.w, r.h, { fill: "#24242c", stroke: "#5a5a66" });
  s += rect(r.x, r.y, r.w, r.h, { fill: "url(#wudHatch)" });
  if (c.hex.toLowerCase() !== "#ffffff") s += rect(r.x, r.y, r.w, r.h, { fill: c.hex, fillOpacity: 0.35 * c.alpha });
  const name = typeof tex === "number" ? `file ${tex}` : String(tex).split(/[\\/]/).pop() ?? "";
  if (r.w > 24 && r.h > 12) s += centredText(name, fontStyle("GameFontHighlightSmall"), r, 3, "#b0b0b8");
  return s;
}

/** An item: its icon, its name in its quality's colour, and (in a ScrollList's item row) a value at the right. */
function drawItemCell(item: ReturnType<typeof parseItemSample>, x: number, y: number, w: number, h: number, style: FontStyle, withValue: boolean): string {
  const size = rowIconSize(h);
  let s = iconBox(x + CELL_PAD, y + (h - size) / 2, size, qualityColor(item.quality));
  const nameX = x + CELL_PAD + size + 4;
  let right = x + w - CELL_PAD;
  if (withValue && item.value !== "") {
    const v = moneyText(item.value, { short: true });
    const vw = measureText(v, style.size);
    s += drawText(v, style, { x: right - vw, y, h });
    right -= vw + 4;
  }
  s += drawText(item.name, style, { x: nameX, y, w: Math.max(0, right - nameX), h, wrap: false, color: qualityColor(item.quality) });
  return s;
}

/** A list's emptyText, where the generated Lua shows it after SetData({}) (GameFontDisableSmall, 6 in from the rows' top left). */
function drawEmptyText(w: Widget, r: Rect, top: number): string {
  const text = String(prop(w, "emptyText") ?? "");
  if (!text) return "";
  return drawText(text, fontStyle("GameFontDisableSmall"), { x: r.x + 6, y: top + 6, w: Math.max(0, r.w - barRoom(w) - 12), justifyH: "LEFT", justifyV: "TOP", wrap: true });
}

function drawScrollList(w: Widget, r: Rect): string {
  const rh = Math.max(4, Number(prop(w, "rowHeight")) || 18);
  const items = (prop<string[]>(w, "items") ?? []).map(String);
  const style = fontStyle(prop(w, "font"));
  const itemRows = prop<string>(w, "rowStyle") === "item";
  let s = "";
  if (prop<boolean>(w, "backdrop") !== false) s += rect(r.x, r.y, r.w, r.h, { fill: "#000000", fillOpacity: 0.45, stroke: "#3a3a3a" });
  const visible = Math.max(0, Math.floor(r.h / rh));
  const overflow = items.length > visible;
  const rowW = r.w - barRoom(w);
  const placeholder = items.length === 0;
  const asked = prop<unknown>(w, "sampleRows");
  // fill (the default): its items, or a few placeholders; a number: that many rows; samples: its items
  const count =
    typeof asked === "number" ? sampleRowCount(w, visible, undefined).count
    : placeholder ? Math.min(visible, itemRows ? visible : 3) : Math.min(visible, items.length);
  if (count === 0) s += drawEmptyText(w, r, r.y);
  for (let i = 0; i < count; i++) {
    const y = r.y + i * rh;
    if (prop<boolean>(w, "stripes") !== false && i % 2 === 1) s += rect(r.x, y, rowW, rh, { fill: "#ffffff", fillOpacity: 0.04 });
    if (itemRows) {
      const it = placeholder
        ? parseItemSample(`${sampleCell({ key: "", title: "", width: 0, minWidth: 0, justify: "LEFT", kind: "item", sortable: false }, i)};${[1234567, 45600, 98, 2500000][i % 4]}`)
        : parseItemSample(items[i % items.length]);
      s += drawItemCell(it, r.x, y, rowW, rh, style, true);
      continue;
    }
    const t = placeholder ? `Row ${i + 1}` : items[i % items.length];
    s += drawText(t, placeholder ? fontStyle("GameFontDisable") : style, {
      x: r.x + 4, y, w: Math.max(0, rowW - 8), h: rh, wrap: false, ...(placeholder ? { color: "#6a6a6a" } : {}),
    });
  }
  if (overflow && count > 0) {
    const bw = Math.min(SCROLLBAR_WIDTH, r.w);
    const bx = r.x + r.w - bw;
    s += rect(bx, r.y, bw, r.h, { fill: "#000000", fillOpacity: 0.35 });
    const th = Math.max(16, (r.h * visible) / items.length);
    s += rect(bx + 1, r.y + 1, bw - 2, th - 2, { fill: "#9a7d3e", fillOpacity: 0.9, rx: 2 });
  }
  return s;
}

/** The sort arrows in a sorted Table heading (the game's arrow textures, as AH Broadcast's headings). */
export const SORT_ARROW_UP = "|TInterface\\Buttons\\Arrow-Up-Up:12:12:0:-2|t";
export const SORT_ARROW_DOWN = "|TInterface\\Buttons\\Arrow-Down-Up:12:12:0:2|t";

/** One cell of a Table row, by its column's kind. */
function drawCell(c: ColumnInfo & { x: number; w: number }, value: string, x0: number, y: number, rh: number, style: FontStyle): string {
  const x = x0 + c.x;
  switch (c.kind) {
    case "item":
      return drawItemCell(parseItemSample(value), x, y, c.w, rh, style, false);
    case "icon": {
      const size = rowIconSize(rh);
      const ix = c.justify === "CENTER" ? x + (c.w - size) / 2 : c.justify === "RIGHT" ? x + c.w - CELL_PAD - size : x + CELL_PAD;
      return iconBox(ix, y + (rh - size) / 2, size);
    }
    case "money":
      return drawText(moneyText(value), style, { x: x + CELL_PAD, y, w: Math.max(0, c.w - CELL_PAD * 2), h: rh, justifyH: c.justify, wrap: false });
  }
  return drawText(value, style, { x: x + CELL_PAD, y, w: Math.max(0, c.w - CELL_PAD * 2), h: rh, justifyH: c.justify, wrap: false });
}

function drawTable(w: Widget, r: Rect): string {
  const g = tableGeometry(w, r);
  const style = fontStyle(prop(w, "font"));
  const head = fontStyle(prop(w, "headerFont"));
  let s = "";
  if (prop<boolean>(w, "backdrop") !== false) s += rect(r.x, r.y, r.w, r.h, { fill: "#000000", fillOpacity: 0.45, stroke: "#3a3a3a" });
  // headings, the sorted one with its arrow
  if (g.header.h > 0) {
    const sortKey = String(prop(w, "sortColumn") ?? "");
    const down = prop<boolean>(w, "sortDescending") === true;
    for (const c of g.columns) {
      let t = c.title;
      if (sortKey && c.key === sortKey && c.title) t += " " + (down ? SORT_ARROW_DOWN : SORT_ARROW_UP);
      s += drawText(t, head, { x: r.x + c.x + CELL_PAD, y: g.header.y, w: Math.max(0, c.w - CELL_PAD * 2), h: g.header.h, justifyH: c.justify, wrap: false });
    }
    s += line(r.x, g.rows.y - 0.5, r.x + g.header.w, g.rows.y - 0.5, "#9a7d3e", 1, 0.45);
  }
  // sample rows (sampleRows: every row that fits, a number, or as many as the samples); none: the empty text
  const { count, cycle } = sampleRowCount(w, g.visible, longestSample(g.columns));
  if (count === 0) s += drawEmptyText(w, r, g.rows.y);
  for (let i = 0; i < count; i++) {
    const y = g.rows.y + i * g.rowHeight;
    if (prop<boolean>(w, "stripes") !== false && i % 2 === 1) s += rect(r.x, y, g.rows.w, g.rowHeight, { fill: "#ffffff", fillOpacity: 0.04 });
    for (const c of g.columns) s += drawCell(c, sampleCell(c, i, cycle), r.x, y, g.rowHeight, style);
  }
  // the scroll bar beside the rows (the game shows it once there are more rows than fit; drawn while the rows fill it)
  if (g.bar.h > 0 && count >= g.visible && count > 0) {
    s += rect(g.bar.x, g.bar.y, g.bar.w, g.bar.h, { fill: "#000000", fillOpacity: 0.35 });
    s += rect(g.bar.x + 1, g.bar.y + 1, g.bar.w - 2, Math.max(8, Math.min(g.bar.h, 24)) - 2, { fill: "#9a7d3e", fillOpacity: 0.9, rx: 2 });
  }
  return s;
}

/** A Custom widget: a placeholder with its label, at its size (the addon draws the real thing). */
function drawCustom(w: Widget, r: Rect): string {
  let s = "";
  const bd = prop<string>(w, "backdrop");
  if (bd && bd !== "none") s += drawFrame(w, r);
  s += rect(r.x, r.y, r.w, r.h, { fill: "url(#wudCustom)", stroke: "#5fb3b3", strokeOpacity: 0.7, dash: "6 3" });
  const label = String(prop(w, "label") ?? "");
  const builder = String(prop(w, "builder") ?? "");
  const small = fontStyle("GameFontHighlightSmall");
  const lh = lineHeight(small.size);
  const sub = builder ? `h.${builder}(frame)` : "Custom";
  const both = label && r.h >= lh * 2 + 4;
  const y0 = r.y + (r.h - (both ? lh * 2 + 2 : lh)) / 2;
  if (label) s += drawText(label, small, { x: r.x + 4, y: y0, w: Math.max(0, r.w - 8), h: lh, justifyH: "CENTER", wrap: false, color: "#9fd8d8" });
  if (both || !label) s += drawText(sub, fontStyle("GameFontDisableSmall"), { x: r.x + 4, y: both ? y0 + lh + 2 : y0, w: Math.max(0, r.w - 8), h: lh, justifyH: "CENTER", wrap: false, color: "#6f9a9a" });
  return s;
}

// ---------------------------------------------------------------------------
// item slots

interface SlotLook extends Omit<SlotMarks, "note"> {
  item?: ReturnType<typeof parseItemSample>;
  /** The empty slot's texture (its name is shown faintly, e.g. Head). */
  emptyTexture?: unknown;
  note?: string;
  border?: boolean;
  selected?: boolean;
  countFont?: unknown;
  noteFont?: unknown;
}

/** One item button: a dark inset square; an item's icon, quality border, count and note; or the empty slot. */
function drawSlot(r: Rect, look: SlotLook): string {
  let s = rect(r.x, r.y, r.w, r.h, { fill: "#0b0b0e", stroke: "#3c3a36" });
  s += rect(r.x + 1, r.y + 1, r.w - 2, r.h - 2, { fill: "#000000", fillOpacity: 0.55, stroke: "#000000", strokeOpacity: 0.8 });
  const it = look.item;
  if (it) {
    const inset = 2;
    // a ghost: faded and grey (the game: desaturated, alpha 0.4)
    let icon = iconBox(r.x + inset, r.y + inset, r.w - inset * 2, "#2a2a32");
    if (look.border !== false && it.quality >= 2) icon += rect(r.x, r.y, r.w, r.h, { stroke: look.ghost ? "#9d9d9d" : qualityColor(it.quality), strokeWidth: 1.5, rx: 1 });
    s += look.ghost ? `<g opacity="0.4" data-ghost="1">${icon}</g>` : icon;
    const count = Number(it.value);
    if (Number.isFinite(count) && count > 1) {
      const style = fontStyle(look.countFont ?? "NumberFontNormal");
      const t = String(count);
      const tw = measureText(t, style.size);
      s += drawText(t, style, { x: r.x + r.w - 2 - tw, y: r.y + r.h - 2 - lineHeight(style.size) });
    }
  } else {
    const label = emptySlotLabel(look.emptyTexture);
    if (label && r.w >= 18) {
      const style = fontStyle("GameFontDisableSmall");
      s += drawText(label, { ...style, size: Math.min(style.size, Math.max(6, r.w / 4)) }, { x: r.x + 1, y: r.y, w: r.w - 2, h: r.h, justifyH: "CENTER", wrap: false, color: "#5c5a54" });
    }
  }
  if (look.note) s += drawText(look.note, fontStyle(look.noteFont ?? "NumberFontNormalSmall"), { x: r.x + 2, y: r.y + 1 });
  if (look.selected) s += rect(r.x - 1, r.y - 1, r.w + 2, r.h + 2, { fill: "#ffd100", fillOpacity: 0.12, stroke: "#ffd100", strokeWidth: 2, rx: 2 });
  // the blinking border, drawn at its brightest
  if (look.pulse) s += `<g data-pulse="1">${rect(r.x, r.y, r.w, r.h, { stroke: "#ffd100", strokeWidth: 2.5, rx: 1 })}</g>`;
  if (look.arrow !== undefined) {
    // a small arrow at the top right (the game's ChatFrameExpandArrow), its text left of it
    const size = Math.max(8, Math.floor(r.w * 0.38));
    const x0 = r.x + r.w - size, y0 = r.y;
    const k = size * 0.32, cx = x0 + size / 2, cy = y0 + size / 2;
    const pts = look.arrowDir === "LEFT"
      ? [[cx + k * 0.7, cy - k], [cx + k * 0.7, cy + k], [cx - k * 0.8, cy]]
      : [[cx - k * 0.7, cy - k], [cx - k * 0.7, cy + k], [cx + k * 0.8, cy]];
    s += `<polygon data-arrow="${look.arrowDir === "LEFT" ? "LEFT" : "RIGHT"}" points="${pts.map(([a, b]) => `${n(a)},${n(b)}`).join(" ")}" fill="#ffd100" stroke="#000000" stroke-opacity="0.7" stroke-width="0.8"/>`;
    if (typeof look.arrow === "string" && look.arrow !== "") {
      const style = fontStyle(look.noteFont ?? "NumberFontNormalSmall");
      const tw = measureText(look.arrow, style.size);
      s += drawText(look.arrow, style, { x: x0 + 1 - tw, y: y0 + (size - lineHeight(style.size)) / 2, color: "#ffd100" });
    }
  }
  return s;
}

function drawItemSlot(w: Widget, r: Rect): string {
  const sample = String(prop(w, "sample") ?? "");
  return drawSlot(r, {
    item: sample ? parseItemSample(sample) : undefined,
    emptyTexture: prop(w, "emptyTexture"),
    note: String(prop(w, "note") ?? ""),
    border: prop<boolean>(w, "border") !== false,
    selected: prop<boolean>(w, "selected") === true,
    countFont: prop(w, "font"),
    noteFont: prop(w, "noteFont"),
    ghost: prop<boolean>(w, "ghost") === true,
    pulse: prop<boolean>(w, "pulse") === true,
    arrow: prop<boolean>(w, "arrow") === true ? String(prop(w, "arrowText") ?? "") || true : undefined,
    arrowDir: prop(w, "arrowDir") === "LEFT" ? "LEFT" : "RIGHT",
  });
}

function drawItemGrid(w: Widget, r: Rect): string {
  const g = itemGridGeometry(w, r);
  let s = "";
  if (prop<boolean>(w, "backdrop") === true) s += rect(r.x, r.y, r.w, r.h, { fill: "#000000", fillOpacity: 0.45, stroke: "#3a3a3a" });
  const own = (prop<string[]>(w, "samples") ?? []).map(String);
  const samples = own.length ? own : SAMPLE_SLOT_ITEMS;
  const fits = g.columns * g.rows;
  const empty = Math.max(0, Math.floor(Number(prop(w, "sampleEmpty")) || 0));
  const asked = prop<unknown>(w, "sampleRows");
  // fill: every slot that fits (less the empty ones); a number: that many; samples: as many as it has
  const items =
    typeof asked === "number" && Number.isFinite(asked) ? Math.max(0, Math.floor(asked))
    : asked === "samples" && own.length ? own.length
    : Math.max(0, fits - empty);
  const total = items + empty;
  if (items === 0) {
    const text = String(prop(w, "emptyText") ?? "");
    if (text) s += drawText(text, fontStyle("GameFontDisableSmall"), { x: r.x + 6, y: r.y + 6, w: Math.max(0, r.w - barRoom(w) - 12), justifyH: "LEFT", justifyV: "TOP", wrap: true });
  }
  const border = prop<boolean>(w, "border") !== false;
  const shown = Math.min(total, fits);
  for (let i = 0; i < shown; i++) {
    const item = i < items ? parseSlotSample(samples[i % samples.length]) : undefined;
    s += drawSlot(g.slot(i), {
      item, emptyTexture: prop(w, "emptyTexture"), border, countFont: prop(w, "font"),
      note: item?.note, ghost: item?.ghost, pulse: item?.pulse, arrow: item?.arrow, arrowDir: item?.arrowDir,
    });
  }
  // the scroll bar, once there are more rows than fit
  const rowsNeeded = Math.ceil(total / g.columns);
  if (items > 0 && rowsNeeded > g.rows && g.bar.h > 0) {
    s += rect(g.bar.x, g.bar.y, g.bar.w, g.bar.h, { fill: "#000000", fillOpacity: 0.35 });
    const th = Math.max(16, (g.bar.h * g.rows) / rowsNeeded);
    s += rect(g.bar.x + 1, g.bar.y + 1, g.bar.w - 2, th - 2, { fill: "#9a7d3e", fillOpacity: 0.9, rx: 2 });
  }
  return s;
}

function fraction(w: Widget): number {
  const lo = Number(prop(w, "min")) || 0, hi = Number(prop(w, "max")) || 0, v = Number(prop(w, "value")) || 0;
  return hi > lo ? Math.max(0, Math.min(1, (v - lo) / (hi - lo))) : 0;
}

function drawSlider(w: Widget, r: Rect): string {
  const f = fraction(w);
  let s = "";
  if (prop<string>(w, "orientation") === "VERTICAL") {
    s += rect(r.x + r.w / 2 - 3, r.y, 6, r.h, { fill: "#0a0a0a", stroke: "#6a5a3a", rx: 3 });
    const cy = r.y + 6 + f * Math.max(0, r.h - 12);
    s += rect(r.x + r.w / 2 - 8, cy - 5, 16, 10, { fill: "url(#wudThumb)", stroke: "#3a2e10", rx: 2 });
  } else {
    s += rect(r.x, r.y + r.h / 2 - 3, r.w, 6, { fill: "#0a0a0a", stroke: "#6a5a3a", rx: 3 });
    const cx = r.x + 6 + f * Math.max(0, r.w - 12);
    s += rect(cx - 5, r.y + r.h / 2 - 8, 10, 16, { fill: "url(#wudThumb)", stroke: "#3a2e10", rx: 2 });
  }
  return s;
}

function drawStatusBar(w: Widget, r: Rect): string {
  const f = fraction(w);
  const c = parseColor(prop(w, "color"), "#1fbf1f");
  let s = rect(r.x, r.y, r.w, r.h, { fill: "#000000", fillOpacity: 0.55 });
  s += rect(r.x, r.y, r.w * f, r.h, { fill: c.hex, fillOpacity: c.alpha });
  s += rect(r.x, r.y, r.w * f, r.h / 2, { fill: "#ffffff", fillOpacity: 0.12 });
  s += rect(r.x, r.y, r.w, r.h, { stroke: "#000000", strokeOpacity: 0.9 });
  const text = String(prop(w, "text") ?? "");
  if (text) s += centredText(text, fontStyle("GameFontHighlightSmall"), r, 2);
  return s;
}

/** The tab buttons of a Tabs widget, as drawn (the editor can hit-test them to switch pages). */
export function tabRects(w: Widget, r: Rect): { title: string; rect: Rect }[] {
  const titles = (prop<string[]>(w, "tabs") ?? []).map(String);
  const TAB_ROW_HEIGHT = tabRowHeight(w);
  const style = fontStyle("GameFontNormalSmall");
  const out: { title: string; rect: Rect }[] = [];
  let x = r.x + 4;
  for (const t of titles) {
    const tw = Math.max(60, Math.ceil(measureText(t, style.size)) + 24);
    out.push({ title: t, rect: { x, y: r.y, w: tw, h: TAB_ROW_HEIGHT } });
    x += tw + 2;
  }
  return out;
}

function drawTabs(w: Widget, r: Rect): string {
  const TAB_ROW_HEIGHT = tabRowHeight(w);
  const sel = (Number(prop(w, "selected")) || 1) - 1;
  const tabs = tabRects(w, r);
  const rowY = r.y + TAB_ROW_HEIGHT;
  let s = rect(r.x, rowY, r.w, Math.max(0, r.h - TAB_ROW_HEIGHT), { fill: "#000000", fillOpacity: 0.25 });
  tabs.forEach((t, i) => {
    if (i === sel) return;
    const tr = { x: t.rect.x, y: t.rect.y + 5, w: t.rect.w, h: TAB_ROW_HEIGHT - 5 };
    s += rect(tr.x, tr.y, tr.w, tr.h + 2, { fill: "#16130e", stroke: "#4e4130", rx: 3 });
    s += centredText(t.title, fontStyle("GameFontHighlightSmall"), tr, 6, "#c8c8c8");
  });
  s += line(r.x, rowY + 0.5, r.x + r.w, rowY + 0.5, GOLD_EDGE, 1);
  const t = tabs[sel];
  if (t) {
    const tr = { x: t.rect.x, y: t.rect.y + 1, w: t.rect.w, h: TAB_ROW_HEIGHT - 1 };
    s += rect(tr.x, tr.y, tr.w, tr.h + 1, { fill: "#2b2419", stroke: GOLD_EDGE, rx: 3 });
    s += rect(tr.x + 1, rowY - 1, tr.w - 2, 2.5, { fill: "#2b2419" });
    s += centredText(t.title, fontStyle("GameFontNormalSmall"), tr, 6);
  }
  return s;
}

/** A Dropdown's items: "value=Text" or plain "Text". */
export function dropdownItems(w: Widget): { value: string; text: string }[] {
  return (prop<string[]>(w, "items") ?? []).map((it) => {
    const s = String(it);
    const i = s.indexOf("=");
    return i > 0 ? { value: s.slice(0, i), text: s.slice(i + 1) } : { value: s, text: s };
  });
}

function drawDropdown(w: Widget, r: Rect): string {
  const items = dropdownItems(w);
  const v = String(prop(w, "value") ?? "");
  const shown = items.find((i) => i.value === v) ?? items[0];
  let s = rect(r.x, r.y, r.w, r.h, { fill: "#0b0b0b", fillOpacity: 0.92, stroke: "#6a5a3a", rx: 3 });
  const bw = Math.min(r.h, r.w);
  const bx = r.x + r.w - bw;
  s += rect(bx + 2, r.y + 2, bw - 4, r.h - 4, { fill: "url(#wudRed)", stroke: "#b8933f", rx: 2 });
  const cx = bx + bw / 2, cy = r.y + r.h / 2;
  s += `<polygon points="${n(cx - 4)},${n(cy - 2)} ${n(cx + 4)},${n(cy - 2)} ${n(cx)},${n(cy + 3)}" fill="#ffd100"/>`;
  if (shown) s += drawText(shown.text, fontStyle("GameFontHighlightSmall"), { x: r.x + 8, y: r.y, w: Math.max(0, r.w - bw - 12), h: r.h, wrap: false });
  return s;
}

function drawWidget(w: Widget, r: Rect, textHasWidth: boolean, layout: Layout, guides: boolean): string {
  switch (w.type) {
    case "Window": return drawWindow(w, r);
    case "Frame": return drawFrame(w, r, guides);
    case "Button": return drawButton(w, r);
    case "CheckButton": return drawCheck(w, r);
    case "EditBox": return drawEditBox(w, r);
    case "Text": return drawTextWidget(w, r, textHasWidth);
    case "Money": return drawTextWidget(w, r, textHasWidth);
    case "Table": return drawTable(w, r);
    case "Custom": return drawCustom(w, r);
    case "ItemSlot": return drawItemSlot(w, r);
    case "ItemGrid": return drawItemGrid(w, r);
    case "Texture": return drawTexture(w, r);
    case "ScrollList": return drawScrollList(w, r);
    case "Slider": return drawSlider(w, r);
    case "StatusBar": return drawStatusBar(w, r);
    case "Tabs": return drawTabs(w, r);
    case "Dropdown": return drawDropdown(w, r);
    case "ResizeGrip": return drawResizeGrip(r);
    case "GameTab": return drawGameTab(w, r, layout);
    case "GameFrame": return drawGameFrame(w, r, layout);
  }
  return "";
}

// ---------------------------------------------------------------------------
// the game's own windows: drawn plainly, in cooler colours and with a hatched
// edge, so it's clear which parts are the game's (not editable) and which are
// the layout's additions

const GAME_EDGE = "#7f8aa0";
const GAME_TEXT = "#c7cede";

/** A game tab under a frame (the game's own, or one a GameTab adds). */
function drawBottomTab(title: string, t: Rect, chosen: boolean, game: boolean): string {
  let s = "";
  const top = chosen ? t.y : t.y + 3;
  const h = t.h - (top - t.y);
  s += rect(t.x, top, t.w, h, {
    fill: game ? (chosen ? "#2a2f3a" : "#181b22") : chosen ? "#2b2419" : "#16130e",
    stroke: game ? GAME_EDGE : chosen ? GOLD_EDGE : "#6a5636",
    strokeOpacity: game ? 0.8 : 1,
    rx: 4,
    dash: game ? "3 2" : undefined,
  });
  const style = fontStyle(chosen ? "GameFontHighlightSmall" : "GameFontNormalSmall");
  s += centredText(title, style, { x: t.x, y: top, w: t.w, h: h - 4 }, 6, game ? (chosen ? "#ffffff" : GAME_TEXT) : undefined);
  return s;
}

function drawGameFrame(w: Widget, r: Rect, layout: Layout): string {
  const info = gameInfo(w);
  const spec = info.spec;
  const chosenTab = selectedGameTab(layout, w.id);
  let s = "";
  // body and hatched edge
  s += rect(r.x, r.y, r.w, r.h, { fill: "#12151b", fillOpacity: 0.97, rx: 5 });
  s += rect(r.x, r.y, r.w, r.h, { stroke: "url(#wudGameHatch)", strokeWidth: 5, rx: 5 });
  s += rect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1, { stroke: GAME_EDGE, strokeWidth: 1, rx: 5 });
  // portrait, title bar, close button
  const portrait = spec?.portrait ?? false;
  if (portrait) s += `<circle cx="${n(r.x + 26)}" cy="${n(r.y + 24)}" r="24" fill="#1e2430" stroke="${GAME_EDGE}" stroke-dasharray="3 2"/>`;
  const left = portrait ? 56 : 6;
  s += rect(r.x + left, r.y + 3, r.w - left - 30, 19, { fill: "#202634", rx: 3 });
  const tabW = chosenTab ? layout.widgets[chosenTab] : undefined;
  const shownTitle = tabW ? String(prop(tabW, "title") || prop(tabW, "text") || "") : info.title;
  s += drawText(shownTitle, fontStyle("GameFontNormal"), { x: r.x + left, y: r.y + 3, w: Math.max(0, r.w - left - 30), h: 19, justifyH: "CENTER", wrap: false, color: GAME_TEXT });
  const bx = r.x + r.w - 25, by = r.y + 3;
  s += rect(bx, by, 20, 20, { fill: "#2a303c", stroke: GAME_EDGE, rx: 3 });
  s += line(bx + 6, by + 6, bx + 14, by + 14, GAME_TEXT, 2);
  s += line(bx + 14, by + 6, bx + 6, by + 14, GAME_TEXT, 2);
  // its own content (unless an added tab is drawn as chosen)
  const c = contentRect(spec, r);
  if (!chosenTab) {
    s += rect(c.x, c.y, c.w, c.h, { fill: "url(#wudGameFill)", stroke: GAME_EDGE, strokeOpacity: 0.5, dash: "4 3" });
    s += drawText(`${info.name}'s own content`, fontStyle("GameFontDisable"), { x: c.x, y: c.y, w: c.w, h: Math.min(c.h, 60), justifyH: "CENTER", wrap: false, color: "#8a93a6" });
  } else {
    s += rect(c.x, c.y, c.w, c.h, { fill: "#07080b", stroke: GAME_EDGE, strokeOpacity: 0.35 });
  }
  // the game's tabs under it
  gameTabRects(spec, r).forEach((t, i) => {
    s += drawBottomTab(t.title, t.rect, !chosenTab && i === 0, true);
  });
  // whose it is, at the bottom left (inside, small)
  const tag = `game: ${info.name}`;
  const tw = measureText(tag, 9) + 8;
  s += rect(r.x + 3, r.y + r.h - 15, tw, 12, { fill: "#000000", fillOpacity: 0.55, rx: 2 });
  s += `<text x="${n(r.x + 7)}" y="${n(r.y + r.h - 6)}" font-family="${FONT_FAMILY}" font-size="9" fill="#9fb0cc">${escapeXml(tag)}</text>`;
  return s;
}

function drawGameTab(w: Widget, r: Rect, layout: Layout): string {
  const chosen = !!w.parent && selectedGameTab(layout, w.parent) === w.id;
  return drawBottomTab(String(prop(w, "text") ?? ""), r, chosen, false);
}

function drawResizeGrip(r: Rect): string {
  let s = "";
  const x = r.x + r.w - 1, y = r.y + r.h - 1;
  const k = Math.min(r.w, r.h) / 16;
  for (const d of [14, 10, 6]) s += line(x - d * k, y, x, y - d * k, "#d8c08a", 1.4, 0.95);
  return s;
}

// ---------------------------------------------------------------------------
// the picture

const DEFS = `<defs>
<linearGradient id="wudTitle" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3d3020"/><stop offset="1" stop-color="#1b150d"/></linearGradient>
<linearGradient id="wudRed" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a3200f"/><stop offset="1" stop-color="#4a0c06"/></linearGradient>
<linearGradient id="wudGrey" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a4a4a"/><stop offset="1" stop-color="#262626"/></linearGradient>
<linearGradient id="wudThumb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e0c888"/><stop offset="1" stop-color="#8a7030"/></linearGradient>
<pattern id="wudHatch" width="8" height="8" patternUnits="userSpaceOnUse"><path d="M0,8 L8,0" stroke="#ffffff" stroke-opacity="0.1" stroke-width="1"/></pattern>
<pattern id="wudGameHatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#1a1e27"/><rect width="3" height="6" fill="#5d6780"/></pattern>
<pattern id="wudGameFill" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="10" height="10" fill="#0c0e13"/><rect width="2" height="10" fill="#7f8aa0" fill-opacity="0.12"/></pattern>
<pattern id="wudCustom" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><rect width="12" height="12" fill="#0d1717" fill-opacity="0.85"/><rect width="2" height="12" fill="#5fb3b3" fill-opacity="0.14"/></pattern>
<linearGradient id="wudIcon" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4a4a58"/><stop offset="1" stop-color="#1c1c24"/></linearGradient>
<pattern id="wudChecker" width="16" height="16" patternUnits="userSpaceOnUse"><rect width="16" height="16" fill="#2b2b2b"/><rect width="8" height="8" fill="#363636"/><rect x="8" y="8" width="8" height="8" fill="#363636"/></pattern>
</defs>`;

/** What a widget covers when drawn (a check box's label hangs out of its rect). */
function drawnBounds(w: Widget, r: Rect, layout?: Layout): Rect {
  if (w.type === "GameFrame" && layout && (gameInfo(w).spec?.tabs.length || gameTabsOf(layout, w.id).length)) {
    // its tabs hang under it
    return { x: r.x, y: r.y, w: r.w, h: r.h - GAME_TAB.overlap + GAME_TAB.h };
  }
  if (w.type === "CheckButton") {
    const l = checkLabelRect(w, r);
    const x2 = Math.max(r.x + r.w, l.x + l.w), y1 = Math.min(r.y, l.y), y2 = Math.max(r.y + r.h, l.y + l.h);
    return { x: r.x, y: y1, w: x2 - r.x, h: y2 - y1 };
  }
  return r;
}

/** Whether a widget or one of its parents (up to `stop`'s parent) is hidden. */
function hiddenUp(layout: Layout, id: string, stop?: string): boolean {
  for (let x: string | undefined = id; x; x = layout.widgets[x]?.parent) {
    const w = layout.widgets[x];
    if (!w) return false;
    if (prop<boolean>(w, "hidden") === true) return true;
    if (x === stop) return false;
  }
  return false;
}

export function renderSVG(layout: Layout, opts: SvgOptions = {}): string {
  layout = applyState(layout, opts.state);
  const guides = opts.guides !== false;
  const scale = opts.scale && opts.scale > 0 ? opts.scale : 1;
  const { rects, stretched } = computeRectsDetailed(layout);
  const only = opts.only && layout.widgets[opts.only] ? opts.only : undefined;
  // without the design aids, hidden widgets (and what they hold) aren't drawn, as in the game
  const order = drawnWidgets(layout, only).filter((id) => guides || !hiddenUp(layout, id, only));
  const drawn = new Set(order);

  // the view: the whole screen, or the widget drawn alone with a small margin
  let view: Rect;
  if (only && order.length) {
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const id of order) {
      const b = drawnBounds(layout.widgets[id], rects[id], layout);
      x1 = Math.min(x1, b.x); y1 = Math.min(y1, b.y);
      x2 = Math.max(x2, b.x + b.w); y2 = Math.max(y2, b.y + b.h);
    }
    const m = 4;
    view = { x: Math.floor(x1 - m), y: Math.floor(y1 - m), w: 0, h: 0 };
    view.w = Math.max(1, Math.ceil(x2 + m) - view.x);
    view.h = Math.max(1, Math.ceil(y2 + m) - view.y);
  } else {
    const s = screenOf(layout);
    view = { x: 0, y: 0, w: s.w, h: s.h };
  }

  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n(view.w * scale)}" height="${n(view.h * scale)}" viewBox="${n(view.x)} ${n(view.y)} ${n(view.w)} ${n(view.h)}" xml:space="preserve" style="white-space:pre" font-family="${FONT_FAMILY}">`,
  );
  if (opts.embedFont !== false) out.push(`<style>${fontFaceCSS()}</style>`);
  out.push(DEFS);
  const bg = opts.background ?? "dark";
  if (bg === "dark") out.push(rect(view.x, view.y, view.w, view.h, { fill: "#15171c" }));
  else if (bg === "checker") out.push(rect(view.x, view.y, view.w, view.h, { fill: "url(#wudChecker)" }));

  // widgets, nested so a hidden or faded frame fades what it holds
  const draw = (id: string) => {
    const w = layout.widgets[id];
    const r = rects[id];
    let opacity = Number(prop(w, "alpha"));
    if (!Number.isFinite(opacity)) opacity = 1;
    opacity = Math.max(0, Math.min(1, opacity));
    if (prop<boolean>(w, "hidden")) opacity *= 0.35; // (only drawn with the guides on)
    const op = opacity !== 1 ? ` opacity="${n(opacity)}"` : "";
    out.push(`<g data-id="${escapeXml(id)}" data-type="${w.type}"${op}>`);
    // a Tabs page without a backdrop needs no outline: the tabs show where it is
    const page =
      w.type === "Frame" && w.parent && ["Tabs", "GameTab"].includes(layout.widgets[w.parent]?.type) && w.anchors.length === 0 && prop(w, "backdrop") === "none";
    if (!page) out.push(drawWidget(w, r, w.size?.w !== undefined || stretched[id]?.x === true, layout, guides));
    for (const c of w.children ?? []) if (drawn.has(c)) draw(c);
    out.push("</g>");
  };
  if (order.length) draw(order[0]);

  // design aids on top: outlines and ids
  for (const id of opts.highlight ?? []) {
    const r = rects[id];
    if (!r || !drawn.has(id)) continue;
    out.push(rect(r.x - 1, r.y - 1, r.w + 2, r.h + 2, { fill: "#33aaff", fillOpacity: 0.08, stroke: "#33aaff", strokeWidth: 2, dash: "5 3" }));
  }
  if (opts.showIds) {
    const size = 9;
    // a small tag just above each widget's top-left corner (so it hides none of its text),
    // moved inside the picture when it would leave it
    for (const id of order) {
      const r = rects[id];
      const tw = measureText(id, size) + 6, th = size + 4;
      // (a container's tag goes inside its top right corner instead: above it there's often a tab or a title)
      const inside = id !== layout.root && CATALOG[layout.widgets[id].type].canHaveChildren;
      const x = Math.max(view.x, Math.min(inside ? r.x + r.w - tw - 2 : r.x, view.x + view.w - tw));
      const y = Math.max(view.y, Math.min(inside ? r.y + 2 : r.y - th, view.y + view.h - th));
      out.push(rect(x, y, tw, th, { fill: "#000000", fillOpacity: 0.6, rx: 2 }));
      out.push(`<text x="${n(x + 3)}" y="${n(y + 2 + baselineOffset(size, size))}" font-family="${FONT_FAMILY}" font-size="${size}" fill="#7fd4ff">${escapeXml(id)}</text>`);
    }
  }
  out.push("</svg>");
  return out.filter((s) => s !== "").join("\n");
}
