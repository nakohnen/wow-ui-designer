// The editor's frame: top bar, palette and tree on the left, the canvas in
// the middle, the inspector on the right; and the keyboard shortcuts.
import { useEffect } from "react";
import { computeRects } from "@wow-ui-designer/core";
import { StoreContext } from "./context";
import type { EditorStore } from "./store";
import { duplicateOps, moveOps } from "./editOps";
import { TopBar } from "./components/TopBar";
import { Palette } from "./components/Palette";
import { Tree } from "./components/Tree";
import { Canvas } from "./components/Canvas";
import { Inspector } from "./components/Inspector";

export function App({ store }: { store: EditorStore }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => handleKey(store, e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [store]);
  return (
    <StoreContext.Provider value={store}>
      <div className="app">
        <TopBar />
        <aside className="left">
          <section>
            <h2>Widgets</h2>
            <Palette />
          </section>
          <section className="tree-section">
            <h2>Tree</h2>
            <Tree />
          </section>
        </aside>
        <main className="middle">
          <Canvas />
        </main>
        <aside className="right">
          <Inspector />
        </aside>
      </div>
    </StoreContext.Provider>
  );
}

/** Arrow keys nudge (Shift: 10), Delete removes, Ctrl+D duplicates, Ctrl+Z / Ctrl+Shift+Z undo and redo. */
export function handleKey(store: EditorStore, e: KeyboardEvent): void {
  const t = e.target as HTMLElement | null;
  if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
  const ctrl = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  if (ctrl && key === "z") {
    e.preventDefault();
    if (e.shiftKey) store.redo();
    else store.undo();
    return;
  }
  if (ctrl && key === "y") {
    e.preventDefault();
    store.redo();
    return;
  }
  const { layout, selection } = store.getState();
  if (!layout || !selection || !layout.widgets[selection]) return;
  if (ctrl && key === "d") {
    e.preventDefault();
    if (selection === layout.root) return;
    const d = duplicateOps(layout, selection);
    store.commit(d.ops, d.newId);
    return;
  }
  if (e.key === "Delete" || e.key === "Backspace") {
    if (selection === layout.root) return;
    e.preventDefault();
    store.commit([{ op: "remove", id: selection }], null);
    return;
  }
  const arrows: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
  };
  const a = arrows[e.key];
  if (a) {
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    store.commit(moveOps(layout, computeRects(layout), selection, a[0] * step, a[1] * step));
  }
}
