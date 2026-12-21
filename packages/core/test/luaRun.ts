// Runs generated Lua with lua5.1 against the frame mock (test/lua/uimock.lua)
// and reads back what the Lua printed. Nothing is written to disk: the
// script goes in on stdin.
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Layout, Rect } from "../src/types.js";
import { computeRects, shownText } from "../src/rects.js";
import { generateLua } from "../src/lua.js";
import { prop } from "../src/catalog.js";
import { screenOf } from "../src/model.js";

const here = dirname(fileURLToPath(import.meta.url));

/** A Lua long string that can't close early. */
function long(s: string): string {
  let eq = "=";
  while (s.includes("]" + eq + "]")) eq += "=";
  return `[${eq}[\n${s}]${eq}]`;
}

export interface LuaRun {
  ok: boolean;
  out: string;
  err: string;
  lines: string[];
  rects: Record<string, Rect>;
}

/**
 * Builds the layout in the mock, then runs `steps` (Lua, with f the frames,
 * M the mock, calls the handlers' calls log) and prints every widget's rectangle.
 * `before`: Lua run after the mock is installed, before the layout loads
 * (M.InstallGame(), M.InstallLibAHTab(), ...).
 */
export function runLua(layout: Layout, steps = "", handlers?: string, before = ""): LuaRun {
  const gen = generateLua(layout);
  const rects = computeRects(layout);
  const screen = screenOf(layout);
  const sizes: string[] = [];
  for (const w of Object.values(layout.widgets)) {
    if (w.type !== "Text" && w.type !== "Money") continue;
    const r = rects[w.id];
    sizes.push(`M.textSizes[${JSON.stringify(prop(w, "font") + "|" + shownText(w))}] = { ${r.w}, ${r.h} }`);
  }
  const ids = Object.keys(layout.widgets);
  const script = `
package.path = ${JSON.stringify(join(here, "lua") + "/?.lua")} .. ";" .. package.path
local M = require("uimock")
M.SCREEN_W, M.SCREEN_H = ${screen.w}, ${screen.h}
M.Install()
${before}
${sizes.join("\n")}
local ns = {}
local function load(text, name)
  local chunk, err = loadstring(text, name)
  if not chunk then error(err) end
  chunk("TestAddon", ns)
end
load(${long(handlers ?? gen.handlersFile.text)}, "${gen.handlersFile.path}")
load(${long(gen.layoutFile.text)}, "${gen.layoutFile.path}")
calls = {}
local H = ns["${layout.handlers || layout.name + "Handlers"}"] or {}
-- every handler logs its call
for _, name in ipairs({ ${[...new Set(Object.values(layout.widgets).flatMap((w) => [...Object.values(w.scripts).map((b) => b!.handler), ...(w.type === "Custom" && w.props.builder ? [String(w.props.builder)] : [])]))].map((h) => JSON.stringify(h)).join(", ")} }) do
  H[name] = function(self, ...) calls[#calls + 1] = name; print("CALL " .. name .. " " .. table.concat({ tostring((select(1, ...))), tostring((select(2, ...))), tostring((select(3, ...))) }, " ")) end
end
local f = ns.Layouts["${layout.name}"].Create(nil, H)
local function rectOf(id)
  local o = f[id]
  if o and o.box then o = o.box end
  return o
end
${steps}
for _, id in ipairs({ ${ids.map((i) => JSON.stringify(i)).join(", ")} }) do
  local o = rectOf(id)
  if o then
    local l, b, w, h = M.Resolve(o)
    print(string.format("RECT %s %.3f %.3f %.3f %.3f", id, l, b, w, h))
  end
end
`;
  const res = spawnSync("lua5.1", ["-"], { input: script, encoding: "utf8" });
  const lines = (res.stdout ?? "").split("\n").filter(Boolean);
  const out: Record<string, Rect> = {};
  for (const l of lines) {
    const m = l.match(/^RECT (\S+) (\S+) (\S+) (\S+) (\S+)$/);
    if (m) {
      const [x, b, w, h] = m.slice(2).map(Number);
      out[m[1]] = { x, y: screen.h - (b + h), w, h };
    }
  }
  return { ok: res.status === 0, out: res.stdout ?? "", err: res.stderr ?? "", lines, rects: out };
}
