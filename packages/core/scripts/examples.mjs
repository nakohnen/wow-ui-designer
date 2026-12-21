// Renders and generates every layout in the repository's examples folder
// into examples/out (run with: npm run examples).
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { generateLua, validate } from "../dist/index.js";
import { renderPNG } from "../dist/png.js";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "examples");
const out = join(dir, "out");
mkdirSync(out, { recursive: true });
for (const file of readdirSync(dir).filter((f) => f.endsWith(".layout.json"))) {
  const layout = JSON.parse(readFileSync(join(dir, file), "utf8"));
  for (const i of validate(layout)) console.log(`${file}: ${i.level}${i.widget ? ` (${i.widget})` : ""}: ${i.message}`);
  const gen = generateLua(layout);
  writeFileSync(join(out, gen.layoutFile.path), gen.layoutFile.text);
  writeFileSync(join(out, gen.handlersFile.path), gen.handlersFile.text);
  writeFileSync(join(out, `${layout.name}.png`), await renderPNG(layout, { only: layout.root }));
  writeFileSync(join(out, `${layout.name}.ids.png`), await renderPNG(layout, { only: layout.root, showIds: true, scale: 2 }));
  console.log(`${file}: ${gen.layoutFile.path}, ${gen.handlersFile.path}, ${layout.name}.png`);
}
