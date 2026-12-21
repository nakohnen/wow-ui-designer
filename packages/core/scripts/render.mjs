// Renders a layout file to a PNG: node scripts/render.mjs <layout.json> <out.png> [scale] [ids] [noguides]
// (ids: each widget's id over it; noguides: no dashed outlines on frames without a backdrop)
// (the built package: run npm run build first).
import { readFileSync, writeFileSync } from "node:fs";
import { validate } from "../dist/index.js";
import { renderPNG } from "../dist/png.js";

const [file, out, scale = "1", ...flags] = process.argv.slice(2);
const layout = JSON.parse(readFileSync(file, "utf8"));
for (const i of validate(layout)) console.log(`${i.level}${i.widget ? ` (${i.widget})` : ""}: ${i.message}`);
writeFileSync(out, await renderPNG(layout, { only: layout.root, scale: Number(scale), showIds: flags.includes("ids"), guides: !flags.includes("noguides") }));
