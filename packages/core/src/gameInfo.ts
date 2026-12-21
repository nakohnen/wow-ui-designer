// What a GameFrame widget stands for: its catalog entry (if the catalog
// knows the frame) with the widget's own props over it.

import type { GameFrameSpec, GameTabSystem, Layout, Widget } from "./types.js";
import { prop } from "./catalog.js";
import { gameFrameSpec } from "./gameFrames.js";

export interface GameInfo {
  /** The global name. */
  name: string;
  spec?: GameFrameSpec;
  /** The addon that makes it later; undefined: always there. */
  addon?: string;
  title: string;
  tabSystem: GameTabSystem;
}

export function gameInfo(w: Widget): GameInfo {
  const name = String(prop(w, "frame") ?? "");
  const spec = gameFrameSpec(name);
  const addon = String(prop(w, "addon") ?? "") || spec?.addon;
  const title = String(prop(w, "title") ?? "") || spec?.title || name;
  const ts = String(prop(w, "tabSystem") ?? "");
  const tabSystem = (ts || spec?.tabSystem || "none") as GameTabSystem;
  return { name, spec, addon: addon || undefined, title, tabSystem };
}

/** The GameFrame a widget is part of (itself or its nearest GameFrame ancestor), or null. */
export function gameFrameOf(layout: Layout, id: string): string | null {
  let cur: string | undefined = id;
  const seen = new Set<string>();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const w: Widget | undefined = layout.widgets[cur];
    if (!w) return null;
    if (w.type === "GameFrame") return cur;
    cur = w.parent;
  }
  return null;
}

/** The GameTabs of a GameFrame, in order. */
export function gameTabsOf(layout: Layout, gameFrame: string): string[] {
  return (layout.widgets[gameFrame]?.children ?? []).filter((c) => layout.widgets[c]?.type === "GameTab");
}

/** The GameTab drawn as chosen on a GameFrame (the first with selected), or null. */
export function selectedGameTab(layout: Layout, gameFrame: string): string | null {
  return gameTabsOf(layout, gameFrame).find((t) => prop<boolean>(layout.widgets[t], "selected") === true) ?? null;
}
