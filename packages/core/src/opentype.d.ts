// The little of opentype.js the core uses (the package has no types of its own).
declare module "opentype.js" {
  export interface Font {
    unitsPerEm: number;
    ascender: number;
    descender: number;
    getAdvanceWidth(text: string, fontSize: number, options?: { kerning?: boolean }): number;
    charToGlyphIndex(ch: string): number;
  }
  export function parse(buffer: ArrayBuffer): Font;
  const opentype: { parse(buffer: ArrayBuffer): Font };
  export default opentype;
}
