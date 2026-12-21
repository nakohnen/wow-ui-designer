import { describe, expect, it } from "vitest";
import { inflateSync } from "node:zlib";
import { renderSVG } from "../src/svg.js";
import { renderPNG } from "../src/png.js";
import { computeRects } from "../src/rects.js";
import { example } from "./helpers.js";

/** Width, height and RGBA pixels of a PNG (8-bit RGBA, as resvg writes). */
function decodePNG(png: Uint8Array) {
  const buf = Buffer.from(png);
  expect(buf.subarray(1, 4).toString()).toBe("PNG");
  let off = 8;
  let w = 0, h = 0, depth = 0, color = 0;
  const idat: Buffer[] = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.subarray(off + 4, off + 8).toString();
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === "IHDR") { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; color = data[9]; }
    if (type === "IDAT") idat.push(data);
    off += 12 + len;
  }
  expect(depth).toBe(8);
  expect(color).toBe(6);
  const raw = inflateSync(Buffer.concat(idat));
  const bpp = 4, stride = w * bpp;
  const px = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x];
      const a = x >= bpp ? px[y * stride + x - bpp] : 0;
      const b = y > 0 ? px[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y > 0 ? px[(y - 1) * stride + x - bpp] : 0;
      let p = v;
      if (f === 1) p = v + a;
      else if (f === 2) p = v + b;
      else if (f === 3) p = v + ((a + b) >> 1);
      else if (f === 4) { const q = a + b - c; const pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); p = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
      px[y * stride + x] = p & 255;
    }
  }
  return { w, h, px };
}

describe("renderSVG", () => {
  const l = example();

  it("draws the screen, every shown widget and the embedded font", () => {
    const svg = renderSVG(l);
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain('viewBox="0 0 1366 768"');
    expect(svg).toContain("@font-face");
    for (const id of ["window", "tabs", "pageGeneral", "chkSounds", "editNote", "btnSave", "ddSort"]) expect(svg).toContain(`data-id="${id}"`);
    // pages of other tabs aren't drawn
    expect(svg).not.toContain('data-id="list"');
    for (const t of ["My Addon Settings", "Play sounds", "Save", "Cancel", "General", "Price"]) expect(svg).toContain(`>${t}<`);
    expect(svg).not.toMatch(/NaN|undefined/);
  });

  it("crops to one widget, scales, outlines and shows ids", () => {
    const r = computeRects(l).window;
    const svg = renderSVG(l, { only: "window", scale: 2, showIds: true, highlight: ["btnSave"], background: "checker", embedFont: false });
    const m = svg.match(/width="(\d+)" height="(\d+)" viewBox="(-?\d+) (-?\d+) (\d+) (\d+)"/)!;
    expect(Number(m[3])).toBe(Math.floor(r.x - 4));
    expect(Number(m[1])).toBe(Number(m[5]) * 2);
    expect(svg).not.toContain("@font-face");
    expect(svg).toContain(">btnSave<");
    expect(svg).toContain("wudChecker");
    expect(svg).toContain('stroke="#33aaff"');
  });

  it("shows the selected tab's page", () => {
    const l2 = structuredClone(l);
    l2.widgets.tabs.props.selected = 2;
    const svg = renderSVG(l2);
    expect(svg).toContain('data-id="list"');
    expect(svg).toContain(">Linen Cloth<");
    expect(svg).not.toContain('data-id="chkSounds"');
  });

  it("escapes text", () => {
    const l2 = structuredClone(l);
    l2.widgets.btnSave.props.text = "<Save & go>";
    expect(renderSVG(l2)).toContain("&lt;Save &amp; go&gt;");
  });
});

describe("renderPNG", () => {
  it("renders the window at its size, with ink in it", async () => {
    const l = example();
    const r = computeRects(l).window;
    const png = await renderPNG(l, { only: "window", background: "none" });
    const { w, h, px } = decodePNG(png);
    expect(w).toBe(Math.ceil(r.x + r.w + 4) - Math.floor(r.x - 4));
    expect(h).toBe(Math.ceil(r.y + r.h + 4) - Math.floor(r.y - 4));
    let opaque = 0, gold = 0;
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] > 200) opaque++;
      if (px[i] > 200 && px[i + 1] > 160 && px[i + 2] < 80 && px[i + 3] > 200) gold++;
    }
    expect(opaque).toBeGreaterThan(w * h * 0.8);
    expect(gold).toBeGreaterThan(200); // the gold text (title, labels) is drawn: the font loaded
    // the corner outside the rounded window stays clear
    expect(px[3]).toBe(0);
  });

  it("scales", async () => {
    const png = await renderPNG(example(), { only: "btnSave", scale: 3 });
    const { w, h } = decodePNG(png);
    expect(w).toBe((90 + 8) * 3);
    expect(h).toBe((22 + 8) * 3);
  });
});
