// Building operations from what the user does on the canvas and in the tree.
// These work on hand-made layouts and rectangles, so they test the editor's
// maths alone (screen y down, WoW y up).
import { describe, expect, it } from "vitest";
import type { Layout, Rect } from "@wow-ui-designer/core";
import {
  addOps,
  duplicateOps,
  hitAll,
  moveOps,
  reanchorOps,
  resizeOps,
  suggestHandler,
  treeDropOps,
  changedIds,
  stableStringify,
} from "../src/editOps";
import { placement, snapRect, snapTargets, resizeRect, nearestPoint } from "../src/geometry";

function sample(): Layout {
  return {
    version: 1,
    name: "Main",
    root: "main",
    screen: { w: 1000, h: 800 },
    widgets: {
      main: { id: "main", type: "Window", children: ["save", "box", "label"], anchors: [], size: { w: 400, h: 300 }, props: {}, scripts: {} },
      save: {
        id: "save",
        type: "Button",
        parent: "main",
        children: [],
        anchors: [{ point: "TOPLEFT", relativeTo: "$parent", relativePoint: "TOPLEFT", x: 20, y: -40 }],
        size: { w: 100, h: 22 },
        props: {},
        scripts: {},
      },
      box: {
        id: "box",
        type: "Frame",
        parent: "main",
        children: ["inner"],
        anchors: [
          { point: "TOPLEFT", x: 10, y: -80 },
          { point: "BOTTOMRIGHT", x: -10, y: 10 },
        ],
        props: {},
        scripts: {},
      },
      inner: { id: "inner", type: "Text", parent: "box", children: [], anchors: [{ point: "CENTER", relativeTo: "save", x: 0, y: 0 }], props: {}, scripts: {} },
      label: { id: "label", type: "Text", parent: "main", children: [], anchors: [], size: { w: 50, h: 12 }, props: {}, scripts: {} },
    },
  };
}

// The rectangles computeRects would give for `sample` (window centred on 1000x800).
const rects: Record<string, Rect> = {
  main: { x: 300, y: 250, w: 400, h: 300 },
  save: { x: 320, y: 290, w: 100, h: 22 },
  box: { x: 310, y: 330, w: 380, h: 210 },
  inner: { x: 345, y: 295, w: 50, h: 12 },
  label: { x: 475, y: 394, w: 50, h: 12 },
};

describe("moving", () => {
  it("a drag right and down shifts the first anchor right and DOWN in WoW terms", () => {
    const ops = moveOps(sample(), rects, "save", 15, 25);
    expect(ops).toEqual([
      {
        op: "update",
        id: "save",
        set: { anchors: [{ point: "TOPLEFT", relativeTo: "$parent", relativePoint: "TOPLEFT", x: 35, y: -65 }] },
      },
    ]);
  });

  it("a drag up gives a larger y", () => {
    const ops = moveOps(sample(), rects, "save", 0, -10);
    expect((ops[0] as any).set.anchors[0].y).toBe(-30);
  });

  it("moves both anchors of a stretched widget, so it keeps its size", () => {
    const ops = moveOps(sample(), rects, "box", 5, 5);
    expect((ops[0] as any).set.anchors).toEqual([
      { point: "TOPLEFT", x: 15, y: -85 },
      { point: "BOTTOMRIGHT", x: -5, y: 5 },
    ]);
  });

  it("gives a widget without anchors a CENTER anchor where it was dropped", () => {
    const ops = moveOps(sample(), rects, "label", 30, -20);
    expect((ops[0] as any).set.anchors).toEqual([{ point: "CENTER", x: 30, y: 20 }]);
  });

  it("makes no op for no movement and rounds fractions", () => {
    expect(moveOps(sample(), rects, "save", 0.2, -0.3)).toEqual([]);
    expect((moveOps(sample(), rects, "save", 2.6, 0)[0] as any).set.anchors[0].x).toBe(23);
  });
});

describe("resizing", () => {
  it("dragging the bottom-right handle changes the size only", () => {
    const to = resizeRect(rects.save, "br", 20, 8);
    expect(resizeOps(sample(), rects, "save", to)).toEqual([{ op: "update", id: "save", set: { size: { w: 120, h: 30 } } }]);
  });

  it("dragging the top-left handle moves the TOPLEFT anchor too", () => {
    const to = resizeRect(rects.save, "tl", -10, -10);
    expect(resizeOps(sample(), rects, "save", to)).toEqual([
      {
        op: "update",
        id: "save",
        set: {
          anchors: [{ point: "TOPLEFT", relativeTo: "$parent", relativePoint: "TOPLEFT", x: 10, y: -30 }],
          size: { w: 110, h: 32 },
        },
      },
    ]);
  });

  it("a stretched widget keeps no size; only its anchors change", () => {
    const to = resizeRect(rects.box, "r", -30, 0);
    const ops = resizeOps(sample(), rects, "box", to);
    expect(ops).toEqual([
      { op: "update", id: "box", set: { anchors: [{ point: "TOPLEFT", x: 10, y: -80 }, { point: "BOTTOMRIGHT", x: -40, y: 10 }] } },
    ]);
  });

  it("never goes below the minimum size", () => {
    expect(resizeRect(rects.save, "l", 500, 0).w).toBe(4);
  });
});

describe("placement and re-anchoring", () => {
  it("offsets relative to another widget use that widget's rectangle", () => {
    const p = placement(sample(), rects, "inner", { x: 360, y: 300, w: 50, h: 12 });
    // inner's centre at (385, 306), save's centre at (370, 301): 15 right, 5 down.
    expect(p.anchors).toEqual([{ point: "CENTER", relativeTo: "save", x: 15, y: -5 }]);
  });

  it("Alt-drop anchors to the chosen point of the target", () => {
    const moved: Rect = { x: 440, y: 290, w: 100, h: 22 };
    const ops = reanchorOps(sample(), rects, "save", moved, "box", "TOPRIGHT", "TOPLEFT");
    // box's TOPRIGHT is (690, 330); save's TOPLEFT (440, 290) is 250 left and 40 up.
    expect(ops).toEqual([
      {
        op: "update",
        id: "save",
        set: { anchors: [{ point: "TOPLEFT", relativeTo: "box", relativePoint: "TOPRIGHT", x: -250, y: 40 }], size: { w: 100, h: 22 } },
      },
    ]);
  });

  it("re-anchoring to the parent says $parent", () => {
    const ops = reanchorOps(sample(), rects, "save", rects.save, "main", "TOPLEFT", "TOPLEFT");
    expect((ops[0] as any).set.anchors[0]).toEqual({ point: "TOPLEFT", relativeTo: "$parent", relativePoint: "TOPLEFT", x: 20, y: -40 });
  });

  it("finds the nearest named point", () => {
    expect(nearestPoint(rects.main, 699, 251)).toBe("TOPRIGHT");
    expect(nearestPoint(rects.main, 500, 400)).toBe("CENTER");
  });
});

describe("snapping", () => {
  const targets = snapTargets([rects.main, rects.box]);

  it("snaps a moved rectangle to a nearby edge and returns a guide", () => {
    const s = snapRect({ x: 313, y: 500, w: 50, h: 20 }, targets, { threshold: 6, grid: 0 });
    expect(s.rect.x).toBe(310);
    expect(s.guides.some((g) => g.axis === "x" && g.at === 310)).toBe(true);
  });

  it("snaps centres to centres", () => {
    const s = snapRect({ x: 473, y: 600, w: 50, h: 20 }, targets, { threshold: 6, grid: 0 });
    expect(s.rect.x + s.rect.w / 2).toBe(500);
  });

  it("falls back to the grid", () => {
    const s = snapRect({ x: 1, y: 3, w: 10, h: 10 }, { xs: [], ys: [] }, { threshold: 4, grid: 8 });
    expect(s.rect).toEqual({ x: 0, y: 0, w: 10, h: 10 });
    expect(s.guides).toEqual([]);
  });

  it("only snaps the edges a resize handle moves", () => {
    const s = snapRect({ x: 313, y: 500, w: 384, h: 20 }, targets, { threshold: 6, grid: 0, handle: "r" });
    expect(s.rect.x).toBe(313);
    expect(s.rect.x + s.rect.w).toBe(700);
  });
});

describe("adding and duplicating", () => {
  it("a palette drop adds a widget centred on the drop point, anchored TOPLEFT to its parent", () => {
    const ops = addOps(sample(), rects, "Button", "main", "button1", 400, 300, { w: 100, h: 22 });
    expect(ops).toEqual([
      {
        op: "add",
        widget: {
          id: "button1",
          type: "Button",
          parent: "main",
          anchors: [{ point: "TOPLEFT", relativeTo: "$parent", relativePoint: "TOPLEFT", x: 50, y: -39 }],
          size: { w: 100, h: 22 },
          props: {},
          scripts: {},
        },
      },
    ]);
  });

  it("duplicates a subtree with fresh ids, shifted, its inner anchors pointing at the copies", () => {
    const l = sample();
    l.widgets.inner.anchors = [{ point: "CENTER", relativeTo: "box" }];
    const { ops, newId } = duplicateOps(l, "box");
    expect(newId).toBe("box2");
    expect(ops.map((o) => (o as any).widget.id)).toEqual(["box2", "inner2"]);
    expect((ops[0] as any).index).toBe(2);
    expect((ops[0] as any).widget.anchors[0]).toEqual({ point: "TOPLEFT", x: 20, y: -90 });
    expect((ops[1] as any).widget.parent).toBe("box2");
    expect((ops[1] as any).widget.anchors[0].relativeTo).toBe("box2");
  });
});

describe("tree drops", () => {
  const can = (t: string) => t === "Window" || t === "Frame";

  it("dropping inside a container reparents to its end", () => {
    expect(treeDropOps(sample(), "save", "box", "inside", can as any)).toEqual([{ op: "reparent", id: "save", parent: "box", index: 1 }]);
  });

  it("dropping after a sibling reorders", () => {
    expect(treeDropOps(sample(), "save", "label", "after", can as any)).toEqual([{ op: "reorder", id: "save", index: 2 }]);
  });

  it("dropping before a widget elsewhere reparents at its index", () => {
    expect(treeDropOps(sample(), "label", "inner", "before", can as any)).toEqual([{ op: "reparent", id: "label", parent: "box", index: 0 }]);
  });

  it("refuses drops into itself, into its own children, into non-containers, and moving the root", () => {
    expect(treeDropOps(sample(), "box", "inner", "inside", can as any)).toEqual([]);
    expect(treeDropOps(sample(), "box", "inner", "after", can as any)).toEqual([]);
    expect(treeDropOps(sample(), "label", "save", "inside", can as any)).toEqual([]);
    expect(treeDropOps(sample(), "main", "box", "inside", can as any)).toEqual([]);
    expect(treeDropOps(sample(), "save", "save", "before", can as any)).toEqual([]);
  });
});

describe("small helpers", () => {
  it("suggests handler names", () => {
    expect(suggestHandler("saveButton", "OnClick")).toBe("OnSaveButtonClick");
    expect(suggestHandler("list", "OnRowUpdate")).toBe("OnListRowUpdate");
  });

  it("hits the topmost widget first", () => {
    expect(hitAll(sample(), rects, 350, 300)).toEqual(["inner", "save", "main"]);
  });

  it("finds changed widgets regardless of key order", () => {
    const a = sample();
    const b = sample();
    b.widgets.save = { ...b.widgets.save, props: { text: "Save" } };
    b.widgets.label = Object.fromEntries(Object.entries(b.widgets.label).reverse()) as any;
    expect(changedIds(a, b)).toEqual(["save"]);
    expect(stableStringify({ b: 1, a: [2, { d: 3, c: 4 }] })).toBe('{"a":[2,{"c":4,"d":3}],"b":1}');
  });
});
