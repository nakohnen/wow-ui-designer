import { describe, expect, it } from "vitest";
import type { Layout, Op } from "../src/types.js";
import { applyOp, applyOps } from "../src/ops.js";
import { newId, newLayout } from "../src/model.js";
import { computeRects } from "../src/rects.js";
import { validate } from "../src/validate.js";
import { hitTest } from "../src/hit.js";
import { example } from "./helpers.js";

const freeze = (l: Layout) => JSON.stringify(l);

/** Applies an op, checks the input is untouched, and that the inverse gives the input back. */
function roundTrip(l: Layout, op: Op): Layout {
  const before = freeze(l);
  const { layout, inverse } = applyOp(l, op);
  expect(freeze(l)).toBe(before);
  const back = applyOps(layout, inverse).layout;
  expect(back).toEqual(l);
  return layout;
}

describe("ops", () => {
  const base = example();

  it("every op round-trips through its inverse", () => {
    const ops: Op[] = [
      { op: "add", widget: { id: "extra", type: "Button", parent: "pageGeneral", anchors: [{ point: "BOTTOMLEFT", x: 8, y: 8 }], props: { text: "Extra" }, scripts: {} }, index: 0 },
      { op: "update", id: "btnSave", set: { size: { w: 120, h: 24 }, globalName: "SaveButton" } },
      { op: "update", id: "window", set: { globalName: null as never, anchors: [{ point: "TOP", y: -40 }] } },
      { op: "setProps", id: "btnSave", props: { text: "Keep", tooltip: null, disabled: true } },
      { op: "setScript", id: "btnCancel", script: "OnEnter", binding: { handler: "OnCancelEnter" } },
      { op: "setScript", id: "btnSave", script: "OnClick", binding: null },
      { op: "remove", id: "pageGeneral" },
      { op: "remove", id: "btnSave" },
      { op: "reparent", id: "status", parent: "pageAbout", index: 0 },
      { op: "reorder", id: "btnSave", index: 0 },
      { op: "rename", id: "tabs", to: "mainTabs" },
      { op: "setLayout", set: { name: "Options", addon: null as never, screen: { w: 1920, h: 1080 } } },
    ];
    for (const op of ops) roundTrip(base, op);
  });

  it("applyOps undoes a whole batch", () => {
    const { layout, inverse } = applyOps(base, [
      { op: "add", widget: { id: "x1", type: "Frame", parent: "window", anchors: [], props: {}, scripts: {} } },
      { op: "add", widget: { id: "x2", type: "Text", parent: "x1", anchors: [], props: { text: "Hi" }, scripts: {} } },
      { op: "remove", id: "list" },
      { op: "rename", id: "x1", to: "box" },
    ]);
    expect(layout.widgets.box.children).toEqual(["x2"]);
    expect(applyOps(layout, inverse).layout).toEqual(base);
  });

  it("rename fixes the root, parents, children and anchors", () => {
    let l = applyOp(base, { op: "rename", id: "chkSounds", to: "sounds" }).layout;
    expect(l.widgets.chkSounds).toBeUndefined();
    expect(l.widgets.pageGeneral.children[0]).toBe("sounds");
    expect(l.widgets.chkMinimap.anchors[0].relativeTo).toBe("sounds");
    l = applyOp(l, { op: "rename", id: "window", to: "main" }).layout;
    expect(l.root).toBe("main");
    expect(l.widgets.tabs.parent).toBe("main");
    expect(validate(l).filter((i) => i.level === "error")).toEqual([]);
    expect(computeRects(l).sounds).toEqual(computeRects(base).chkSounds);
  });

  it("remove keeps widgets anchored to the removed one in place", () => {
    const before = computeRects(base);
    const { layout } = applyOp(base, { op: "remove", id: "btnSave" });
    expect(layout.widgets.btnCancel.anchors[0].relativeTo).toBe("$parent");
    expect(computeRects(layout).btnCancel).toEqual(before.btnCancel);
    expect(validate(layout).filter((i) => i.level === "error")).toEqual([]);
  });

  it("throws on invalid ops with a useful message", () => {
    expect(() => applyOp(base, { op: "remove", id: "window" })).toThrow(/root/);
    expect(() => applyOp(base, { op: "rename", id: "list", to: "end" })).toThrow(/identifier/);
    expect(() => applyOp(base, { op: "rename", id: "list", to: "tabs" })).toThrow(/taken/);
    expect(() => applyOp(base, { op: "reparent", id: "tabs", parent: "pageGeneral" })).toThrow(/itself/);
    expect(() => applyOp(base, { op: "setScript", id: "status", script: "OnClick", binding: { handler: "X" } })).toThrow(/no script/);
    expect(() => applyOp(base, { op: "setProps", id: "btnSave", props: { colour: "red" } })).toThrow(/no property/);
    expect(() => applyOp(base, { op: "add", widget: { id: "t", type: "Text", parent: "status", anchors: [], props: {}, scripts: {} } })).toThrow(/can't hold/);
    expect(() => applyOps(base, [{ op: "reorder", id: "btnSave", index: 0 }, { op: "remove", id: "nope" }])).toThrow(/Op 2/);
  });

  it("newLayout, newId and hitTest", () => {
    const l = newLayout("Fresh");
    expect(validate(l)).toEqual([]);
    expect(newId(l, "Button")).toBe("button1");
    expect(newId(l, "Window")).toBe("window1");
    const r = computeRects(base);
    const b = r.btnSave;
    expect(hitTest(base, b.x + 2, b.y + 2)).toBe("btnSave");
    const li = r.list; // on a page not shown (tab 1 is): the page under it is hidden
    expect(hitTest(base, li.x + li.w - 5, li.y + li.h - 5)).toBe("pageGeneral");
    expect(hitTest(base, 1, 1)).toBeNull();
  });

  it("the example has no issues", () => {
    expect(validate(base)).toEqual([]);
  });
});
