// The layout as a PNG picture (Node only: it uses resvg). The same SVG as
// the editor draws, rendered with the same bundled font.

import { Resvg } from "@resvg/resvg-js";
import type { Layout, RenderOptions } from "./types.js";
import { renderSVG } from "./svg.js";
import { fileURLToPath } from "node:url";
import { FONT_FAMILY, FONT_FILE } from "./fontData.js";

/** The bundled font file (in the package's fonts folder, next to src and dist). */
export const FONT_PATH = fileURLToPath(new URL("../fonts/" + FONT_FILE, import.meta.url));

export async function renderPNG(layout: Layout, opts: RenderOptions = {}): Promise<Uint8Array> {
  const svg = renderSVG(layout, opts);
  const resvg = new Resvg(svg, {
    font: {
      fontFiles: [FONT_PATH],
      loadSystemFonts: false,
      defaultFontFamily: FONT_FAMILY,
    },
    shapeRendering: 2,
    textRendering: 1,
  });
  const png = resvg.render().asPng();
  return new Uint8Array(png.buffer, png.byteOffset, png.byteLength);
}
