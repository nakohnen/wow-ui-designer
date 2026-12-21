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
import { CATALOG, SCROLLBAR_WIDTH, TAB_ROW_HEIGHT, prop } from "./catalog.js";
import { FONT_BASE64, FONT_FAMILY, type FontStyle, baselineOffset, fontStyle, lineHeight, measureText, plainText, truncateText, wrapText } from "./font.js";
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
  const esc = escapeXml(t);
  let s = "";
  if (style.outline) {
    s += `<text x="${n(x)}" y="${n(baseline)}" ${common} fill="#000000" stroke="#000000" stroke-width="2" stroke-linejoin="round">${esc}</text>`;
  } else if (style.shadow) {
    s += `<text x="${n(x + 1)}" y="${n(baseline + 1)}" ${common} fill="#000000" fill-opacity="0.85">${esc}</text>`;
  }
  s += `<text x="${n(x)}" y="${n(baseline)}" ${common} fill="${color}">${esc}</text>`;
  return s;
}

/** Text laid out in a box, as a FontString would be. */
function drawText(text: string, style: FontStyle, box: TextBox): string {
  const lh = lineHeight(style.size);
  let lines: string[];
  if (box.w === undefined) lines = plainText(text).split("\n");
  else if (box.wrap) lines = wrapText(text, style.size, box.w);
  else lines = plainText(text).split("\n").map((l) => truncateText(l, style.size, box.w!));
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
  lines.forEach((l, i) => {
    const lw = measureText(l, style.size);
    let x = box.x;
    if (box.w !== undefined) {
      if (box.justifyH === "CENTER") x = box.x + (box.w - lw) / 2;
      else if (box.justifyH === "RIGHT") x = box.x + box.w - lw;
    }
    out += textRun(l, x, top + i * lh + baselineOffset(style.size, lh), style, color);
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

function drawFrame(w: Widget, r: Rect): string {
  switch (prop<string>(w, "backdrop")) {
    case "dark":
      return rect(r.x, r.y, r.w, r.h, { fill: "#000000", fillOpacity: 0.6, stroke: "#7a6235" });
    case "inset":
      return rect(r.x, r.y, r.w, r.h, { fill: "#000000", fillOpacity: 0.75, stroke: "#3c3c3c" });
    case "tooltip":
      return rect(r.x, r.y, r.w, r.h, { fill: "#090914", fillOpacity: 0.92, stroke: "#b0b0b0", strokeWidth: 1.5, rx: 4 });
    default:
      // no backdrop: a faint dashed outline, so it can be seen while designing
      return rect(r.x, r.y, r.w, r.h, { stroke: "#ffffff", strokeOpacity: 0.18, dash: "4 3" });
  }
}

function drawButton(w: Widget, r: Rect): string {
  const off = prop<boolean>(w, "disabled") === true;
  let s = rect(r.x, r.y, r.w, r.h, { fill: off ? "url(#wudGrey)" : "url(#wudRed)", stroke: off ? "#6a6a6a" : "#b8933f", rx: 3 });
  s += line(r.x + 3, r.y + 1.5, r.x + r.w - 3, r.y + 1.5, "#ffffff", 1, 0.16);
  s += centredText(String(prop(w, "text") ?? ""), fontStyle(off ? "GameFontDisable" : "GameFontNormal"), r, 4);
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
  return drawText(String(prop(w, "text") ?? ""), style, {
    x: r.x, y: r.y, w: hasWidth ? r.w : undefined, h: r.h,
    justifyH: prop(w, "justifyH"), justifyV: prop(w, "justifyV"), wrap: prop<boolean>(w, "wordWrap") !== false, color,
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

function drawScrollList(w: Widget, r: Rect): string {
  const rh = Math.max(4, Number(prop(w, "rowHeight")) || 18);
  const items = (prop<string[]>(w, "items") ?? []).map(String);
  const style = fontStyle(prop(w, "font"));
  let s = "";
  if (prop<boolean>(w, "backdrop") !== false) s += rect(r.x, r.y, r.w, r.h, { fill: "#000000", fillOpacity: 0.45, stroke: "#3a3a3a" });
  const visible = Math.max(0, Math.floor(r.h / rh));
  const overflow = items.length > visible;
  const rowW = r.w - SCROLLBAR_WIDTH - 2;
  const placeholder = items.length === 0;
  const count = placeholder ? Math.min(visible, 3) : Math.min(visible, items.length);
  for (let i = 0; i < count; i++) {
    const y = r.y + i * rh;
    if (prop<boolean>(w, "stripes") !== false && i % 2 === 1) s += rect(r.x, y, rowW, rh, { fill: "#ffffff", fillOpacity: 0.04 });
    const t = placeholder ? `Row ${i + 1}` : items[i];
    s += drawText(t, placeholder ? fontStyle("GameFontDisable") : style, {
      x: r.x + 4, y, w: Math.max(0, rowW - 8), h: rh, wrap: false, ...(placeholder ? { color: "#6a6a6a" } : {}),
    });
  }
  if (overflow) {
    const bx = r.x + r.w - SCROLLBAR_WIDTH;
    s += rect(bx, r.y, SCROLLBAR_WIDTH, r.h, { fill: "#000000", fillOpacity: 0.35 });
    const th = Math.max(16, (r.h * visible) / items.length);
    s += rect(bx + 1, r.y + 1, SCROLLBAR_WIDTH - 2, th - 2, { fill: "#9a7d3e", fillOpacity: 0.9, rx: 2 });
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

function drawWidget(w: Widget, r: Rect, textHasWidth: boolean): string {
  switch (w.type) {
    case "Window": return drawWindow(w, r);
    case "Frame": return drawFrame(w, r);
    case "Button": return drawButton(w, r);
    case "CheckButton": return drawCheck(w, r);
    case "EditBox": return drawEditBox(w, r);
    case "Text": return drawTextWidget(w, r, textHasWidth);
    case "Texture": return drawTexture(w, r);
    case "ScrollList": return drawScrollList(w, r);
    case "Slider": return drawSlider(w, r);
    case "StatusBar": return drawStatusBar(w, r);
    case "Tabs": return drawTabs(w, r);
    case "Dropdown": return drawDropdown(w, r);
  }
  return "";
}

// ---------------------------------------------------------------------------
// the picture

const DEFS = `<defs>
<linearGradient id="wudTitle" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3d3020"/><stop offset="1" stop-color="#1b150d"/></linearGradient>
<linearGradient id="wudRed" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a3200f"/><stop offset="1" stop-color="#4a0c06"/></linearGradient>
<linearGradient id="wudGrey" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a4a4a"/><stop offset="1" stop-color="#262626"/></linearGradient>
<linearGradient id="wudThumb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e0c888"/><stop offset="1" stop-color="#8a7030"/></linearGradient>
<pattern id="wudHatch" width="8" height="8" patternUnits="userSpaceOnUse"><path d="M0,8 L8,0" stroke="#ffffff" stroke-opacity="0.1" stroke-width="1"/></pattern>
<pattern id="wudChecker" width="16" height="16" patternUnits="userSpaceOnUse"><rect width="16" height="16" fill="#2b2b2b"/><rect width="8" height="8" fill="#363636"/><rect x="8" y="8" width="8" height="8" fill="#363636"/></pattern>
</defs>`;

/** What a widget covers when drawn (a check box's label hangs out of its rect). */
function drawnBounds(w: Widget, r: Rect): Rect {
  if (w.type === "CheckButton") {
    const l = checkLabelRect(w, r);
    const x2 = Math.max(r.x + r.w, l.x + l.w), y1 = Math.min(r.y, l.y), y2 = Math.max(r.y + r.h, l.y + l.h);
    return { x: r.x, y: y1, w: x2 - r.x, h: y2 - y1 };
  }
  return r;
}

export function renderSVG(layout: Layout, opts: SvgOptions = {}): string {
  const scale = opts.scale && opts.scale > 0 ? opts.scale : 1;
  const { rects, stretched } = computeRectsDetailed(layout);
  const only = opts.only && layout.widgets[opts.only] ? opts.only : undefined;
  const order = drawnWidgets(layout, only);
  const drawn = new Set(order);

  // the view: the whole screen, or the widget drawn alone with a small margin
  let view: Rect;
  if (only && order.length) {
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const id of order) {
      const b = drawnBounds(layout.widgets[id], rects[id]);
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
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n(view.w * scale)}" height="${n(view.h * scale)}" viewBox="${n(view.x)} ${n(view.y)} ${n(view.w)} ${n(view.h)}" xml:space="preserve" font-family="${FONT_FAMILY}">`,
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
    if (prop<boolean>(w, "hidden")) opacity *= 0.35;
    const op = opacity !== 1 ? ` opacity="${n(opacity)}"` : "";
    out.push(`<g data-id="${escapeXml(id)}" data-type="${w.type}"${op}>`);
    // a Tabs page without a backdrop needs no outline: the tabs show where it is
    const page = w.type === "Frame" && w.parent && layout.widgets[w.parent]?.type === "Tabs" && w.anchors.length === 0 && prop(w, "backdrop") === "none";
    if (!page) out.push(drawWidget(w, r, w.size?.w !== undefined || stretched[id]?.x === true));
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
