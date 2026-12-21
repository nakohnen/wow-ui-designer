// Renders a layout file to a PNG: node scripts/render.mjs <layout.json> <out.png> [scale] [ids]
// (the built package: run npm run build first).
import { readFileSync, writeFileSync } from "node:fs";
import { validate } from "../dist/index.js";
import { renderPNG } from "../dist/png.js";

const [file, out, scale = "1", ids] = process.argv.slice(2);
const layout = JSON.parse(readFileSync(file, "utf8"));
for (const i of validate(layout)) console.log(`${i.level}${i.widget ? ` (${i.widget})` : ""}: ${i.message}`);
writeFileSync(out, await renderPNG(layout, { only: layout.root, scale: Number(scale), showIds: ids === "ids" }));
