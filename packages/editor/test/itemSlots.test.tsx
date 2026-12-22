// ItemSlot and ItemGrid in the editor: the palette offers them, the canvas
// draws them with sample items, the inspector edits their props.
import { describe, expect, it } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import { applyOps, newLayout } from "@wow-ui-designer/core";
import { Canvas } from "../src/components/Canvas";
import { Inspector } from "../src/components/Inspector";
import { Palette } from "../src/components/Palette";
import { renderWith, setup } from "./helpers";

function withBag() {
  return applyOps(newLayout("Main"), [
    {
      op: "add",
      widget: { id: "bag", type: "ItemGrid", parent: "window", anchors: [], size: { w: 220, h: 120 }, props: { samples: ["Felcloth;3;12"], sampleEmpty: 3 }, scripts: {} },
    },
    {
      op: "add",
      widget: { id: "head", type: "ItemSlot", parent: "window", anchors: [{ point: "TOPLEFT", x: 10, y: -30 }], props: { emptyTexture: "Interface\\PaperDoll\\UI-PaperDoll-Slot-Head" }, scripts: {} },
    },
  ]).layout;
}

describe("item slots in the editor", () => {
  it("the palette has ItemSlot and ItemGrid", async () => {
    const s = await setup();
    const { container } = renderWith(s.store, <Palette />);
    for (const t of ["ItemSlot", "ItemGrid"]) expect(container.querySelector(`.palette-item[data-type="${t}"]`)).not.toBeNull();
  });

  it("draws the bag's sample items with their quality border and count, and the empty slot by its texture", async () => {
    const s = await setup(withBag());
    const { container } = renderWith(s.store, <Canvas />);
    const bag = container.querySelector('.stage g[data-id="bag"]')!;
    expect(bag.querySelectorAll('rect[stroke="#0070dd"]').length).toBeGreaterThan(1); // every slot a rare Felcloth
    expect([...bag.querySelectorAll("text")].some((t) => t.textContent === "12")).toBe(true);
    const head = container.querySelector('.stage g[data-id="head"]')!;
    expect([...head.querySelectorAll("text")].map((t) => t.textContent)).toContain("Head");
  });

  it("draws marked samples: a ghost, an arrow with its count, a pulsing border", async () => {
    const l = applyOps(withBag(), [{ op: "setProps", id: "bag", props: { samples: ["Felcloth;3;12;;ghost", "Felcloth;3;12;;arrow=5,pulse"], sampleRows: "samples" } }]).layout;
    const s = await setup(l);
    const { container } = renderWith(s.store, <Canvas />);
    const bag = container.querySelector('.stage g[data-id="bag"]')!;
    expect(bag.querySelector('[data-ghost="1"]')).not.toBeNull();
    expect(bag.querySelector('[data-pulse="1"]')).not.toBeNull();
    expect(bag.querySelector('polygon[data-arrow="RIGHT"]')).not.toBeNull();
    expect([...bag.querySelectorAll("text")].some((t) => t.textContent === "5")).toBe(true);
  });

  it("offers a slot's marks in the inspector", async () => {
    const s = await setup(withBag());
    act(() => s.store.select("head"));
    renderWith(s.store, <Inspector />);
    for (const name of ["ghost", "arrow", "arrowText", "arrowDir", "pulse"]) expect(screen.getByLabelText(name)).toBeTruthy();
  });

  it("edits a slot's sample and a grid's slot size", async () => {
    const s = await setup(withBag());
    act(() => s.store.select("head"));
    const { unmount } = renderWith(s.store, <Inspector />);
    const f = screen.getByLabelText("sample");
    fireEvent.change(f, { target: { value: "Lionheart Helm;4" } });
    fireEvent.blur(f);
    await act(() => s.store.settled());
    expect(s.sent.at(-1)).toEqual([{ op: "setProps", id: "head", props: { sample: "Lionheart Helm;4" } }]);
    unmount();
    act(() => s.store.select("bag"));
    renderWith(s.store, <Inspector />);
    const size = screen.getByLabelText("slotSize");
    fireEvent.change(size, { target: { value: "30" } });
    fireEvent.blur(size);
    await act(() => s.store.settled());
    expect(s.sent.at(-1)).toEqual([{ op: "setProps", id: "bag", props: { slotSize: 30 } }]);
  });
});
