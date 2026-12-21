// The bundled font: the game's font names mapped to a size and colour, and
// text measured with the same font file the pictures use, so the anchor
// maths, the SVG and the PNG agree to the pixel.

import opentype from "opentype.js";
import type { Font } from "opentype.js";
import { FONT_BASE64, FONT_FAMILY } from "./fontData.js";

export { FONT_FAMILY, FONT_BASE64 };

export interface FontStyle {
  /** The font's height in WoW units (as the game's font objects). */
  size: number;
  /** "#rrggbb". */
  color: string;
  /** The game draws these fonts with a shadow (1, -1). */
  shadow: boolean;
  /** Drawn with an outline (NumberFontNormal). */
  outline?: boolean;
}

/** The game's font objects the designer knows. */
export const FONTS: Record<string, FontStyle> = {
  GameFontNormal: { size: 12, color: "#ffd100", shadow: true },
  GameFontHighlight: { size: 12, color: "#ffffff", shadow: true },
  GameFontNormalSmall: { size: 10, color: "#ffd100", shadow: true },
  GameFontHighlightSmall: { size: 10, color: "#ffffff", shadow: true },
  GameFontNormalLarge: { size: 16, color: "#ffd100", shadow: true },
  GameFontDisable: { size: 12, color: "#7f7f7f", shadow: true },
  NumberFontNormal: { size: 14, color: "#ffffff", shadow: false, outline: true },
  ChatFontNormal: { size: 14, color: "#ffffff", shadow: true },
};

export const FONT_NAMES = Object.keys(FONTS);

export function fontStyle(name: unknown): FontStyle {
  return (typeof name === "string" && FONTS[name]) || FONTS.GameFontNormal;
}

/** The font file's bytes (decoded once). */
let bytes: Uint8Array | undefined;
export function fontBytes(): Uint8Array {
  if (!bytes) bytes = decodeBase64(FONT_BASE64);
  return bytes;
}

let font: Font | undefined;
function theFont(): Font {
  if (!font) {
    const b = fontBytes();
    const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    const lib = (opentype as unknown as { parse?: typeof opentype.parse; default?: typeof opentype }).parse
      ? opentype
      : (opentype as unknown as { default: typeof opentype }).default;
    font = lib.parse(buf);
  }
  return font;
}

/** A base64 decoder that needs neither atob nor Buffer. */
function decodeBase64(s: string): Uint8Array {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const map = new Int16Array(128).fill(-1);
  for (let i = 0; i < abc.length; i++) map[abc.charCodeAt(i)] = i;
  const clean = s.replace(/[^A-Za-z0-9+/]/g, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = map[clean.charCodeAt(i)], b = map[clean.charCodeAt(i + 1)];
    const c = i + 2 < clean.length ? map[clean.charCodeAt(i + 2)] : -1;
    const d = i + 3 < clean.length ? map[clean.charCodeAt(i + 3)] : -1;
    out[o++] = (a << 2) | (b >> 4);
    if (c >= 0) out[o++] = ((b & 15) << 4) | (c >> 2);
    if (d >= 0) out[o++] = ((c & 3) << 6) | d;
  }
  return out.subarray(0, o);
}

/** The game's escape codes taken out: |cAARRGGBB, |r, and || (a plain bar). */
export function plainText(text: string): string {
  return text.replace(/\|c[0-9a-fA-F]{8}/g, "").replace(/\|r/g, "").replace(/\|\|/g, "|");
}

const widthCache = new Map<string, number>();

/** The width of one line of text at a size, in WoW units. */
export function measureText(text: string, size: number): number {
  const t = plainText(text);
  if (t === "") return 0;
  const key = size + "\u0000" + t;
  let w = widthCache.get(key);
  if (w === undefined) {
    w = theFont().getAdvanceWidth(t, size, { kerning: true });
    if (widthCache.size > 5000) widthCache.clear();
    widthCache.set(key, w);
  }
  return w;
}

/** Where the baseline sits in a line box of `lineHeight` (glyphs centred in it). */
export function baselineOffset(size: number, lineHeight: number): number {
  const f = theFont();
  const asc = (f.ascender / f.unitsPerEm) * size;
  const desc = (-f.descender / f.unitsPerEm) * size;
  return (lineHeight - (asc + desc)) / 2 + asc;
}

/** The height of one line of a font (as the game's GetStringHeight for one line). */
export function lineHeight(size: number): number {
  return size;
}

/** Text broken into lines no wider than `width` (at spaces, else inside a word); "\n" breaks too. */
export function wrapText(text: string, size: number, width: number): string[] {
  const out: string[] = [];
  for (const para of plainText(text).split("\n")) {
    const words = para.split(" ");
    let line = "";
    for (const word of words) {
      const next = line === "" ? word : line + " " + word;
      if (measureText(next, size) <= width + 0.01 || line === "") {
        if (line === "" && measureText(word, size) > width + 0.01) {
          // a word longer than the line: cut it
          let rest = word;
          while (rest !== "" && measureText(rest, size) > width + 0.01) {
            let n = rest.length - 1;
            while (n > 1 && measureText(rest.slice(0, n), size) > width + 0.01) n--;
            out.push(rest.slice(0, n));
            rest = rest.slice(n);
          }
          line = rest;
        } else {
          line = next;
        }
      } else {
        out.push(line);
        line = word;
      }
    }
    out.push(line);
  }
  return out;
}

/** One line cut to `width` with "..." at its end, as the game does. */
export function truncateText(text: string, size: number, width: number): string {
  const t = plainText(text);
  if (measureText(t, size) <= width + 0.01) return t;
  let n = t.length;
  while (n > 0 && measureText(t.slice(0, n) + "...", size) > width + 0.01) n--;
  return n > 0 ? t.slice(0, n) + "..." : "";
}
