// Writes a layout file's Lua next to a folder: node scripts/generate.mjs <layout.json> <out folder>
// (the built package: run npm run build first).
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { generateLua } from "../dist/index.js";

const [file, outDir] = process.argv.slice(2);
const layout = JSON.parse(readFileSync(file, "utf8"));
mkdirSync(outDir, { recursive: true });
const handlersPath = join(outDir, `${layout.name}Handlers.lua`);
const existing = existsSync(handlersPath) ? readFileSync(handlersPath, "utf8") : undefined;
const out = generateLua(layout, { existingHandlers: existing });
writeFileSync(join(outDir, out.layoutFile.path), out.layoutFile.text);
writeFileSync(handlersPath, out.handlersFile.text);
console.log(out.tocLines.join("\n"));
