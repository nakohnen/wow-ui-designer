// Dragging on the canvas sends the right ops, in WoW coordinates (y up).
import { describe, expect, it } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import { computeRects } from "@wow-ui-designer/core";
import { Canvas } from "../src/components/Canvas";
import { handleKey } from "../src/App";
import { renderWith, setup } from "./helpers";

function view() {
  const el = screen.getByTestId("canvas");
  return { el, zoom: Number(el.dataset.zoom), x: Number(el.dataset.panX), y: Number(el.dataset.panY) };
}

describe("canvas", () => {
  it("a drag moves the first anchor's offsets: right is +x, down is -y", async () => {
    const { store, sent } = await setup();
    renderWith(store, <Canvas />);
    fireEvent.click(screen.getByLabelText(/Grid/));
    const v = view();
    const r = computeRects(store.getState().layout!).save;
    const cx = v.x + (r.x + r.w / 2) * v.zoom;
    const cy = v.y + (r.y + r.h / 2) * v.zoom;
    fireEvent.pointerDown(v.el, { button: 0, clientX: cx, clientY: cy, pointerId: 1 });
    expect(store.getState().selection).toBe("save");
    fireEvent.pointerMove(v.el, { clientX: cx + 15 * v.zoom, clientY: cy + 10 * v.zoom, pointerId: 1 });
    fireEvent.pointerMove(v.el, { clientX: cx + 30 * v.zoom, clientY: cy + 20 * v.zoom, pointerId: 1 });
    fireEvent.pointerUp(v.el, { clientX: cx + 30 * v.zoom, clientY: cy + 20 * v.zoom, pointerId: 1 });
    await act(() => store.settled());
    expect(sent).toEqual([
      [
        {
          op: "update",
          id: "save",
          set: { anchors: [{ point: "TOPLEFT", relativeTo: "$parent", relativePoint: "TOPLEFT", x: 50, y: -60 }] },
        },
      ],
    ]);
  });

  it("a click without a drag only selects", async () => {
    const { store, sent } = await setup();
    renderWith(store, <Canvas />);
    const v = view();
    const r = computeRects(store.getState().layout!).box;
    const cx = v.x + (r.x + 5) * v.zoom;
    const cy = v.y + (r.y + 5) * v.zoom;
    fireEvent.pointerDown(v.el, { button: 0, clientX: cx, clientY: cy, pointerId: 1 });
    fireEvent.pointerUp(v.el, { clientX: cx + 1, clientY: cy, pointerId: 1 });
    await act(() => store.settled());
    expect(store.getState().selection).toBe("box");
    expect(sent).toEqual([]);
  });

  it("the bottom-right handle resizes", async () => {
    const { store, sent } = await setup();
    act(() => store.select("save"));
    renderWith(store, <Canvas />);
    fireEvent.click(screen.getByLabelText(/Grid/));
    const v = view();
    const handle = document.querySelector('[data-handle="br"]')!;
    const r = computeRects(store.getState().layout!).save;
    const hx = v.x + (r.x + r.w) * v.zoom;
    const hy = v.y + (r.y + r.h) * v.zoom;
    fireEvent.pointerDown(handle, { button: 0, clientX: hx, clientY: hy, pointerId: 1 });
    fireEvent.pointerMove(v.el, { clientX: hx + 24 * v.zoom, clientY: hy + 9 * v.zoom, pointerId: 1 });
    fireEvent.pointerUp(v.el, { pointerId: 1 });
    await act(() => store.settled());
    expect(sent).toEqual([[{ op: "update", id: "save", set: { size: { w: 124, h: 31 } } }]]);
  });

  it("arrow keys nudge in WoW coordinates, Shift by 10", async () => {
    const { store, sent } = await setup();
    act(() => store.select("save"));
    act(() => handleKey(store, new KeyboardEvent("keydown", { key: "ArrowUp" })));
    act(() => handleKey(store, new KeyboardEvent("keydown", { key: "ArrowRight", shiftKey: true })));
    await act(() => store.settled());
    expect(sent.map((o) => (o[0] as any).set.anchors[0])).toEqual([
      { point: "TOPLEFT", relativeTo: "$parent", relativePoint: "TOPLEFT", x: 20, y: -39 },
      { point: "TOPLEFT", relativeTo: "$parent", relativePoint: "TOPLEFT", x: 30, y: -39 },
    ]);
  });

  it("Delete removes, Ctrl+D duplicates, Ctrl+Z undoes through inverse ops", async () => {
    const { store, sent, layouts } = await setup();
    act(() => store.select("save"));
    act(() => handleKey(store, new KeyboardEvent("keydown", { key: "d", ctrlKey: true })));
    expect(store.getState().selection).toBe("save2");
    act(() => handleKey(store, new KeyboardEvent("keydown", { key: "Delete" })));
    expect(store.getState().layout!.widgets.save2).toBeUndefined();
    act(() => handleKey(store, new KeyboardEvent("keydown", { key: "z", ctrlKey: true })));
    expect(store.getState().layout!.widgets.save2).toBeDefined();
    act(() => handleKey(store, new KeyboardEvent("keydown", { key: "z", ctrlKey: true, shiftKey: true })));
    await act(() => store.settled());
    expect(sent.map((o) => o[0].op)).toEqual(["add", "remove", "add", "remove"]);
    expect(layouts.Main.widgets.save2).toBeUndefined();
  });
});
