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
  GameFontHighlightLarge: { size: 16, color: "#ffffff", shadow: true },
  GameFontNormalHuge: { size: 20, color: "#ffd100", shadow: true },
  GameFontDisable: { size: 12, color: "#7f7f7f", shadow: true },
  GameFontDisableSmall: { size: 10, color: "#7f7f7f", shadow: true },
  GameFontRed: { size: 12, color: "#ff1919", shadow: true },
  GameFontRedSmall: { size: 10, color: "#ff1919", shadow: true },
  GameFontGreen: { size: 12, color: "#19ff19", shadow: true },
  GameFontGreenSmall: { size: 10, color: "#19ff19", shadow: true },
  NumberFontNormal: { size: 14, color: "#ffffff", shadow: false, outline: true },
  NumberFontNormalSmall: { size: 12, color: "#ffffff", shadow: false, outline: true },
  ChatFontNormal: { size: 14, color: "#ffffff", shadow: true },
};

export const FONT_NAMES = Object.keys(FONTS);

/** Whether the designer knows this font object (else it guesses its look from its name). */
export function isKnownFont(name: unknown): boolean {
  return typeof name === "string" && name in FONTS;
}

/**
 * A font the designer doesn't know, guessed from its name the way the game
 * names them: Highlight white, Disable grey, Red, Green, else gold; Tiny,
 * Small, Med, Large, Huge for the size. Validation warns about it.
 */
export function guessFontStyle(name: string): FontStyle {
  const color = /Highlight|White/.test(name) ? "#ffffff" : /Disable|Gray|Grey/.test(name) ? "#7f7f7f" : /Red/.test(name) ? "#ff1919" : /Green/.test(name) ? "#19ff19" : "#ffd100";
  const size = /Tiny/.test(name) ? 9 : /Small/.test(name) ? 10 : /Med/.test(name) ? 14 : /Large/.test(name) ? 16 : /Huge/.test(name) ? 20 : 12;
  return { size, color, shadow: true, ...(/Outline/.test(name) ? { outline: true } : {}) };
}

export function fontStyle(name: unknown): FontStyle {
  if (typeof name === "string" && FONTS[name]) return FONTS[name];
  if (typeof name === "string" && /^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return guessFontStyle(name);
  return FONTS.GameFontNormal;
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

// ---------------------------------------------------------------------------
// the game's escape codes in a text: |cAARRGGBB colours a part up to |r (or
// the next |c), |T path:height:width...|t puts a texture inline (as wide as
// it is high; height 0: the font's size), || is a plain bar. The designer
// lays out the text with each texture as one ICON character and draws it
// (coins, arrows) or a small box where it doesn't know the picture.

/** Stands for an inline texture in the laid-out (plain) text. */
export const ICON = "\uFFFC";

export interface RichText {
  /** The text without the codes, each texture an ICON. */
  plain: string;
  /** Per character of plain (by UTF-16 index): its colour "#rrggbb" from a |c code, or undefined (the font's). */
  colors: (string | undefined)[];
  /** The textures, in order: their paths. */
  icons: string[];
}

export function parseRich(text: string): RichText {
  let plain = "";
  const colors: (string | undefined)[] = [];
  const icons: string[] = [];
  let color: string | undefined;
  for (let i = 0; i < text.length; ) {
    if (text[i] === "|") {
      const rest = text.slice(i);
      const c = /^\|c([0-9a-fA-F]{2})([0-9a-fA-F]{6})/.exec(rest);
      if (c) { color = "#" + c[2].toLowerCase(); i += c[0].length; continue; }
      if (rest.startsWith("|r")) { color = undefined; i += 2; continue; }
      const t = /^\|T([^|]*)\|t/.exec(rest);
      if (t) { plain += ICON; colors.push(color); icons.push(t[1].split(":")[0]); i += t[0].length; continue; }
      if (rest.startsWith("||")) { plain += "|"; colors.push(color); i += 2; continue; }
    }
    plain += text[i];
    colors.push(color);
    i++;
  }
  return { plain, colors, icons };
}

/** The game's escape codes taken out: |cAARRGGBB, |r, || (a plain bar); a |T texture|t becomes ICON. */
export function plainText(text: string): string {
  return text.includes("|") ? parseRich(text).plain : text;
}

const glyphCache = new Map<string, boolean>();
/** Whether the bundled font has a glyph for this character (else it's drawn as a box). */
export function hasGlyph(ch: string): boolean {
  let v = glyphCache.get(ch);
  if (v === undefined) {
    v = ch === ICON ? false : /\s/.test(ch) || theFont().charToGlyphIndex(ch) > 0;
    glyphCache.set(ch, v);
  }
  return v;
}

/** The width of a character the font lacks (drawn as a box), at a size. */
export const MISSING_WIDTH = 0.6;

const widthCache = new Map<string, number>();

/** The width of one line of text at a size, in WoW units (textures: as wide as the size). */
export function measureText(text: string, size: number): number {
  const t = plainText(text);
  if (t === "") return 0;
  const key = size + "\u0000" + t;
  let w = widthCache.get(key);
  if (w === undefined) {
    w = 0;
    let run = "";
    for (const ch of t) {
      if (ch === ICON) { w += size; continue; }
      if (!hasGlyph(ch)) {
        if (run) w += theFont().getAdvanceWidth(run, size, { kerning: true });
        run = "";
        w += size * MISSING_WIDTH;
        continue;
      }
      run += ch;
    }
    if (run) w += theFont().getAdvanceWidth(run, size, { kerning: true });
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
