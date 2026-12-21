// The game's own windows in the editor: the palette offers them, dropping
// one starts a layout on it (or adds a stand-in), the inspector says what
// it is and lets anchors hang on its regions.
import { describe, expect, it } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import { applyOps, computeRects, newLayout, validate } from "@wow-ui-designer/core";
import { Inspector } from "../src/components/Inspector";
import { Palette } from "../src/components/Palette";
import { gameFrameDropOps } from "../src/editOps";
import { placement, stretches } from "../src/geometry";
import { renderWith, setup } from "./helpers";

describe("game frames in the editor", () => {
  it("the palette has a Game frames section, and ResizeGrip and GameTab among the widgets", async () => {
    const s = await setup();
    const { container } = renderWith(s.store, <Palette />);
    expect(screen.getByText("Game frames")).toBeInTheDocument();
    expect(container.querySelector('[data-game-frame="AuctionHouseFrame"]')).not.toBeNull();
    expect(container.querySelector('[data-game-frame="CharacterFrame"]')).not.toBeNull();
    expect(container.querySelector('.palette-item[data-type="ResizeGrip"]')).not.toBeNull();
    expect(container.querySelector('.palette-item[data-type="GameTab"]')).not.toBeNull();
    expect(container.querySelector('.palette-item[data-type="GameFrame"]')).toBeNull();
  });

  it("dropping a game frame on a fresh layout turns it into a layout on that frame", () => {
    const l = newLayout("Main");
    const { ops, id } = gameFrameDropOps(l, "AuctionHouseFrame", 500, 400);
    const next = applyOps(l, ops).layout;
    expect(id).toBe("auctionHouse");
    expect(next.root).toBe("auctionHouse");
    expect(next.widgets.auctionHouse).toMatchObject({ type: "GameFrame", props: { frame: "AuctionHouseFrame" }, size: { w: 800, h: 538 } });
    expect(validate(next)).toEqual([]);
  });

  it("dropping one on a layout with widgets adds a stand-in at the drop point", () => {
    let l = newLayout("Main");
    l = applyOps(l, [{ op: "add", widget: { id: "b", type: "Button", parent: "window", anchors: [], props: {}, scripts: {} } }]).layout;
    const { ops, id } = gameFrameDropOps(l, "TradeFrame", 300, 300);
    const next = applyOps(l, ops).layout;
    expect(next.widgets[id]).toMatchObject({ type: "GameFrame", parent: "window" });
    const r = computeRects(next)[id];
    expect(r.x + r.w / 2).toBe(300);
    expect(r.y + r.h / 2).toBe(300);
    // a game-frame layout takes no second game frame
    expect(gameFrameDropOps(newLayout("X", { gameFrame: "AuctionHouseFrame" }), "TradeFrame", 0, 0).ops).toEqual([]);
  });

  it("the inspector tells what the game frame is and offers its regions to anchors", async () => {
    let l = newLayout("AH", { gameFrame: "AuctionHouseFrame" });
    l = applyOps(l, [
      { op: "add", widget: { id: "scan", type: "Button", parent: "auctionHouse", anchors: [{ point: "TOPLEFT", relativeTo: "auctionHouse", relativePoint: "TOPRIGHT" }], props: {}, scripts: {} } },
    ]).layout;
    const s = await setup(l);
    act(() => s.store.select("auctionHouse"));
    const { unmount } = renderWith(s.store, <Inspector />);
    expect(screen.getByTestId("game-frame-info").textContent).toContain("once Blizzard_AuctionHouseUI has loaded it");
    expect(screen.getByTestId("game-frame-info").textContent).toContain("lastTab");
    unmount();
    act(() => s.store.select("scan"));
    renderWith(s.store, <Inspector />);
    fireEvent.change(screen.getByLabelText("Anchor 1 region"), { target: { value: "lastTab" } });
    await act(() => s.store.settled());
    expect(s.sent[0]).toEqual([
      { op: "update", id: "scan", set: { anchors: [{ point: "TOPLEFT", relativeTo: "auctionHouse", relativePoint: "TOPRIGHT", region: "lastTab" }] } },
    ]);
  });

  it("moving a widget anchored to a region keeps its offsets on the region", () => {
    let l = newLayout("AH", { gameFrame: "AuctionHouseFrame" });
    l = applyOps(l, [
      {
        op: "add",
        widget: { id: "scan", type: "Button", parent: "auctionHouse", anchors: [{ point: "TOPLEFT", relativeTo: "auctionHouse", region: "lastTab", relativePoint: "TOPRIGHT", x: 4 }], props: {}, scripts: {} },
      },
    ]).layout;
    const rects = computeRects(l);
    const p = placement(l, rects, "scan", { ...rects.scan, x: rects.scan.x + 10 });
    expect(p.anchors[0]).toMatchObject({ region: "lastTab", x: 14, y: 0 });
  });

  it("a centre point doesn't stretch (the game's rule)", () => {
    expect(stretches([{ point: "TOPLEFT" }, { point: "RIGHT" }])).toEqual({ w: true, h: false });
    expect(stretches([{ point: "TOP" }, { point: "BOTTOM" }])).toEqual({ w: false, h: true });
    expect(stretches([{ point: "LEFT" }, { point: "CENTER" }])).toEqual({ w: false, h: false });
  });
});
