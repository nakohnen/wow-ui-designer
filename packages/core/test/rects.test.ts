import { describe, expect, it } from "vitest";
import { computeRects } from "../src/rects.js";
import { validate } from "../src/validate.js";
import { measureText } from "../src/font.js";
import { withWidgets } from "./helpers.js";

// the root window: 400x300 centred on 1000x800 -> x 300, y 250
describe("computeRects", () => {
  it("centres a widget without anchors", () => {
    const r = computeRects(withWidgets({ id: "b", type: "Button" }));
    expect(r.window).toEqual({ x: 300, y: 250, w: 400, h: 300 });
    expect(r.b).toEqual({ x: 450, y: 389, w: 100, h: 22 });
  });

  it("places one anchor with offsets (y up)", () => {
    const r = computeRects(withWidgets({ id: "b", type: "Button", anchors: [{ point: "TOPLEFT", x: 10, y: -30 }] }));
    expect(r.b).toEqual({ x: 310, y: 280, w: 100, h: 22 });
    const r2 = computeRects(withWidgets({ id: "b", type: "Button", size: { w: 50, h: 20 }, anchors: [{ point: "BOTTOMRIGHT", x: -5, y: 5 }] }));
    expect(r2.b).toEqual({ x: 645, y: 525, w: 50, h: 20 });
  });

  it("anchors to another widget's point", () => {
    const r = computeRects(
      withWidgets(
        { id: "a", type: "Button", anchors: [{ point: "TOPLEFT", x: 10, y: -30 }] },
        { id: "b", type: "Button", anchors: [{ point: "LEFT", relativeTo: "a", relativePoint: "RIGHT", x: 4 }] },
      ),
    );
    expect(r.b).toEqual({ x: 414, y: 280, w: 100, h: 22 });
  });

  it("stretches between two points and ignores the size on that axis", () => {
    const r = computeRects(
      withWidgets({
        id: "fr", type: "Frame", size: { w: 10, h: 10 },
        anchors: [{ point: "TOPLEFT", x: 10, y: -10 }, { point: "BOTTOMRIGHT", x: -10, y: 10 }],
      }),
    );
    expect(r.fr).toEqual({ x: 310, y: 260, w: 380, h: 280 });
    const r2 = computeRects(
      withWidgets({ id: "fr", type: "Frame", size: { h: 40 }, anchors: [{ point: "TOPLEFT" }, { point: "TOPRIGHT" }] }),
    );
    expect(r2.fr).toEqual({ x: 300, y: 250, w: 400, h: 40 });
  });

  it("nests: a child follows its parent", () => {
    let l = withWidgets({ id: "fr", type: "Frame", size: { w: 100, h: 100 }, anchors: [{ point: "TOPLEFT", x: 20, y: -20 }] });
    l = { ...l, widgets: { ...l.widgets } };
    l.widgets.fr = { ...l.widgets.fr, children: ["t"] };
    l.widgets.t = { id: "t", type: "Texture", parent: "fr", children: [], anchors: [{ point: "BOTTOMRIGHT" }], size: { w: 10, h: 10 }, props: {}, scripts: {} };
    const r = computeRects(l);
    expect(r.t).toEqual({ x: 410, y: 360, w: 10, h: 10 });
  });

  it("gives a Text without a width its text's width", () => {
    const r = computeRects(withWidgets({ id: "t", type: "Text", props: { text: "Hello there" }, anchors: [{ point: "TOPLEFT" }] }));
    expect(r.t.w).toBeCloseTo(measureText("Hello there", 12), 5);
    expect(r.t.h).toBe(12);
  });

  it("fills a Tabs page under the tab row", () => {
    let l = withWidgets({ id: "tabs", type: "Tabs", anchors: [{ point: "TOPLEFT" }, { point: "BOTTOMRIGHT" }] });
    l = JSON.parse(JSON.stringify(l));
    l.widgets.tabs.children = ["p1"];
    l.widgets.p1 = { id: "p1", type: "Frame", parent: "tabs", children: [], anchors: [], props: {}, scripts: {} };
    expect(computeRects(l).p1).toEqual({ x: 300, y: 274, w: 400, h: 276 });
  });

  it("finds anchor cycles and still gives every widget a rectangle", () => {
    const l = withWidgets(
      { id: "a", type: "Button", anchors: [{ point: "LEFT", relativeTo: "b", relativePoint: "RIGHT" }] },
      { id: "b", type: "Button", anchors: [{ point: "LEFT", relativeTo: "a", relativePoint: "RIGHT" }] },
    );
    const r = computeRects(l);
    expect(r.a).toBeDefined();
    expect(r.b).toBeDefined();
    const issues = validate(l);
    expect(issues.some((i) => i.level === "error" && /cycle/i.test(i.message))).toBe(true);
  });

  it("reports anchors to unknown widgets", () => {
    const l = withWidgets({ id: "a", type: "Button" });
    l.widgets.a.anchors = [{ point: "LEFT", relativeTo: "nope" }];
    expect(validate(l).some((i) => i.widget === "a" && /nope/.test(i.message))).toBe(true);
  });
});
