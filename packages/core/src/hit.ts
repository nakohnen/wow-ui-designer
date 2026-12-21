// What the canvas shows, and which widget is at a point.

import type { Layout } from "./types.js";
import { prop } from "./catalog.js";
import { computeRects } from "./rects.js";
import { selectedGameTab } from "./gameInfo.js";

/**
 * The widgets drawn, in drawing order (later ones on top): the tree from
 * `from` (default the root) without editorHidden widgets and without the
 * pages of a Tabs widget other than its selected one, and without the
 * panels of GameTabs not drawn as chosen.
 */
export function drawnWidgets(layout: Layout, from?: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const walk = (id: string) => {
    const w = layout.widgets[id];
    if (!w || seen.has(id) || w.editorHidden) return;
    seen.add(id);
    out.push(id);
    let children = w.children ?? [];
    if (w.type === "Tabs") {
      const pages = children.filter((c) => layout.widgets[c]?.type === "Frame");
      const sel = Number(prop(w, "selected")) || 1;
      const shown = pages[sel - 1];
      children = children.filter((c) => !pages.includes(c) || c === shown);
    }
    // a GameTab's panel shows only while it's the tab drawn as chosen
    if (w.type === "GameTab" && w.parent && selectedGameTab(layout, w.parent) !== id) children = [];
    for (const c of children) walk(c);
  };
  walk(from ?? layout.root);
  return out;
}

/** The topmost widget drawn at a screen point (top left origin), or null. */
export function hitTest(layout: Layout, x: number, y: number): string | null {
  const rects = computeRects(layout);
  const order = drawnWidgets(layout);
  for (let i = order.length - 1; i >= 0; i--) {
    const r = rects[order[i]];
    if (r && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return order[i];
  }
  return null;
}
