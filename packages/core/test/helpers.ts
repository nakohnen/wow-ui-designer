import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Layout, Widget } from "../src/types.js";
import { newLayout } from "../src/model.js";
import { applyOps } from "../src/ops.js";

const here = dirname(fileURLToPath(import.meta.url));

export function example(): Layout {
  return JSON.parse(readFileSync(join(here, "..", "..", "..", "examples", "settings.layout.json"), "utf8"));
}

/** A layout with a root window of 400x300 on a 1000x800 screen, plus these widgets. */
export function withWidgets(...ws: (Partial<Widget> & Pick<Widget, "id" | "type">)[]): Layout {
  const base = newLayout("T", { screen: { w: 1000, h: 800 } });
  return applyOps(
    base,
    ws.map((w) => ({ op: "add" as const, widget: { parent: "window", anchors: [], props: {}, scripts: {}, ...w } })),
  ).layout;
}
