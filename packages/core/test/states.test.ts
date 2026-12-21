// Sample rows and empty lists, columns that fit, hidden widgets, layout
// states, and selected or side-aligned buttons.
import { describe, expect, it } from "vitest";
import { tableColumns } from "../src/catalog.js";
import { applyOps } from "../src/ops.js";
import { computeRects } from "../src/rects.js";
import { renderSVG } from "../src/svg.js";
import { applyState } from "../src/states.js";
import { placeColumns, tableGeometry } from "../src/table.js";
import { validate } from "../src/validate.js";
import { generateLua } from "../src/lua.js";
import type { Layout } from "../src/types.js";
import { withWidgets } from "./helpers.js";
import { runLua } from "./luaRun.js";

const COLS = [
  { key: "item", title: "Item", kind: "item", width: 200, sample: ["Felcloth;3", "Runecloth;1"] },
  { key: "seller", title: "Seller", width: 80, sample: ["Alpha"] },
  { key: "price", title: "Price", width: 100, justify: "RIGHT", kind: "money" },
];

function table(props: Record<string, unknown> = {}): Layout {
  return withWidgets({
    id: "deals",
    type: "Table",
    anchors: [{ point: "TOPLEFT", x: 10, y: -30 }, { point: "BOTTOMRIGHT", x: -10, y: 10 }],
    props: { columns: COLS, ...props },
  });
}

const rowsDrawn = (svg: string) => (svg.match(/url\(#wudIcon\)/g) ?? []).length; // one item icon per row

describe("sample rows", () => {
  it("fills by default, draws a number of rows, or as many as the samples", () => {
    const l = table();
    const visible = tableGeometry(l.widgets.deals, computeRects(l).deals).visible;
    expect(rowsDrawn(renderSVG(l, { embedFont: false }))).toBe(visible);
    expect(rowsDrawn(renderSVG(table({ sampleRows: 1 }), { embedFont: false }))).toBe(1);
    const two = renderSVG(table({ sampleRows: "samples" }), { embedFont: false });
    expect(rowsDrawn(two)).toBe(2);
    expect(two.match(/fill="#ffffff">Alpha<\/text>/g)).toHaveLength(1); // the shorter sample isn't repeated
    expect(validate(table({ sampleRows: "lots" }))[0].message).toMatch(/sampleRows must be a number of rows/);
  });

  it("draws emptyText with 0 rows where the Lua shows it after SetData({})", () => {
    const l = table({ sampleRows: 0, emptyText: "No deals right now." });
    const svg = renderSVG(l, { embedFont: false });
    expect(rowsDrawn(svg)).toBe(0);
    expect(svg).toContain(">No deals right now.</text>");
    const r = computeRects(l).deals;
    const g = tableGeometry(l.widgets.deals, r);
    const run = runLua(
      l,
      `
      f.deals:SetData({ { item = "X" } })
      print("FULL " .. tostring(f.deals.empty:IsShown()))
      f.deals:SetData({})
      local left, bottom, w, h = M.Resolve(f.deals.empty)
      print(string.format("EMPTY %s %s %.2f %.2f %.2f", tostring(f.deals.empty:IsShown()), f.deals.empty:GetText(), left, bottom + h, w))
      `,
    );
    expect(run.err).toBe("");
    expect(run.out).toContain("FULL false");
    const screenH = 800;
    expect(run.out).toContain(`EMPTY true No deals right now. ${(r.x + 6).toFixed(2)} ${(screenH - (g.rows.y + 6)).toFixed(2)} ${(r.w - 12 - 12).toFixed(2)}`);
  });

  it("gives a ScrollList the same: sampleRows, and an emptyText the Lua shows", () => {
    const l = withWidgets({ id: "list", type: "ScrollList", size: { w: 200, h: 100 }, props: { sampleRows: 0, emptyText: "Nothing in the bags." } });
    expect(renderSVG(l, { embedFont: false })).toContain(">Nothing in the bags.</text>");
    const three = withWidgets({ id: "list", type: "ScrollList", size: { w: 200, h: 100 }, props: { sampleRows: 3, items: ["A"] } });
    expect(renderSVG(three, { embedFont: false }).match(/fill="#ffffff">A<\/text>/g)).toHaveLength(3);
    const run = runLua(l, `print("EMPTY " .. tostring(f.list.empty:IsShown())); f.list:SetData({ "x" }); print("FULL " .. tostring(f.list.empty:IsShown()))`);
    expect(run.err).toBe("");
    expect(run.out).toContain("EMPTY true");
    expect(run.out).toContain("FULL false");
  });
});

describe("columns that fit", () => {
  const cols = tableColumns({ type: "Table", props: { columns: [{ key: "name", width: 200 }, { key: "a", width: 60 }, { key: "b", width: 100 }] } });

  it("lets the first column give up width to half, then shrinks all alike (as TradeUI.Fit)", () => {
    expect(placeColumns(cols, 400, "first").map((c) => c.w)).toEqual([240, 60, 100]);
    expect(placeColumns(cols, 300, "first").map((c) => c.w)).toEqual([140, 60, 100]);
    // below 100 + 160: scale 200 / 260
    expect(placeColumns(cols, 200, "first").map((c) => c.w)).toEqual([76, 46, 76]);
    // never below 30%
    expect(placeColumns(cols, 10, "first").map((c) => c.w)).toEqual([30, 18, 30]);
    const withMin = tableColumns({ type: "Table", props: { columns: [{ key: "name", width: 200, minWidth: 150 }, { key: "a", width: 60 }] } });
    expect(placeColumns(withMin, 200, "first").map((c) => c.w)).toEqual([142, 57]); // 200 / 210 of 150 and 60
  });

  it("keeps the scroll bar's room (barRoom) at the right", () => {
    const l = table({ barRoom: 26 });
    const r = computeRects(l).deals;
    const g = tableGeometry(l.widgets.deals, r);
    expect(g.rows.w).toBe(r.w - 26);
    expect(g.bar.x).toBe(r.x + r.w - 10);
  });

  it("refits in the game when the window is resized", () => {
    const l = table({ fit: "first", columns: [{ key: "name", width: 300, kind: "item" }, { key: "a", width: 60 }, { key: "b", width: 100 }], barRoom: 14 });
    expect(validate(l)).toEqual([]);
    const run = runLua(
      l,
      `
      local function widths() local t = {} for i, c in ipairs(f.deals.columns) do t[i] = string.format("%.0f", c.w) end return table.concat(t, ",") end
      print("START " .. widths())
      f.window:SetSize(300, 300)
      print("SMALL " .. widths())
      local l0 = M.Resolve(f.deals)
      local lb = M.Resolve(f.deals.heads[3])
      print(string.format("HEAD3 %.0f", lb - l0))
      `,
    );
    expect(run.err).toBe("");
    const inner = (w: number) => w - 20 - 14;
    const want = (w: number) => placeColumns(tableColumns(l.widgets.deals), inner(w), "first").map((c) => c.w.toFixed(0)).join(",");
    expect(run.out).toContain(`START ${want(400)}`);
    expect(run.out).toContain(`SMALL ${want(300)}`);
    expect(want(300)).not.toBe(want(400));
    const third = placeColumns(tableColumns(l.widgets.deals), inner(300), "first")[2];
    expect(run.out).toContain(`HEAD3 ${third.x.toFixed(0)}`);
  });
});

function linkWindow(): Layout {
  let l = withWidgets(
    { id: "none", type: "Text", anchors: [{ point: "TOPLEFT", x: 12, y: -40 }], props: { text: "None yet." } },
    { id: "peer", type: "Text", anchors: [{ point: "TOPLEFT", x: 12, y: -40 }], props: { text: "Alt account" } },
    { id: "keyText", type: "Text", anchors: [{ point: "TOPLEFT", x: 12, y: -80 }], props: { text: "ABCD EFGH", hidden: true } },
    { id: "btnSend", type: "Button", anchors: [{ point: "BOTTOMLEFT", x: 12, y: 12 }], props: { text: "Send key" } },
  );
  l = applyOps(l, [
    {
      op: "setLayout",
      set: {
        states: [
          { name: "alone", show: ["none"] },
          { name: "linked", show: ["peer"], props: { btnSend: { text: "Send again", disabled: true } } },
          { name: "sent", show: ["peer", "keyText"], hide: ["btnSend"] },
        ],
        startState: "alone",
      },
    },
  ]).layout;
  return l;
}

describe("hidden widgets and states", () => {
  it("draws hidden widgets faint with the guides, not at all without them", () => {
    const l = linkWindow();
    expect(renderSVG(l, { embedFont: false })).toContain(">ABCD EFGH</text>");
    expect(renderSVG(l, { embedFont: false, guides: false })).not.toContain("ABCD EFGH");
  });

  it("draws a state: what it shows and the props it changes", () => {
    const l = linkWindow();
    expect(validate(l)).toEqual([]);
    const alone = renderSVG(l, { embedFont: false, guides: false, state: "alone" });
    expect(alone).toContain(">None yet.</text>");
    expect(alone).not.toContain("Alt account");
    const linked = renderSVG(l, { embedFont: false, guides: false, state: "linked" });
    expect(linked).toContain("Alt account");
    expect(linked).not.toContain("None yet.");
    expect(linked).toContain(">Send again</text>");
    const sent = applyState(l, "sent");
    expect(sent.widgets.keyText.props.hidden).toBe(false);
    expect(sent.widgets.btnSend.props.hidden).toBe(true);
    expect(applyState(l, "nope")).toBe(l);
  });

  it("switches states in the game with f:SetState, starting in startState", () => {
    const l = linkWindow();
    const run = runLua(
      l,
      `
      local function seen() return table.concat({ tostring(f.none:IsShown()), tostring(f.peer:IsShown()), tostring(f.keyText:IsShown()), tostring(f.btnSend:IsShown()), f.btnSend:GetText(), tostring(f.btnSend:IsEnabled()) }, " ") end
      print("START " .. f:GetState() .. " " .. seen())
      f:SetState("linked")
      print("LINKED " .. seen())
      f:SetState("sent")
      print("SENT " .. seen())
      f:SetState("alone")
      print("ALONE " .. seen())
      `,
    );
    expect(run.err).toBe("");
    expect(run.out).toContain("START alone true false false true Send key true");
    expect(run.out).toContain("LINKED false true false true Send again false");
    expect(run.out).toContain("SENT false true true false Send key true");
    expect(run.out).toContain("ALONE true false false true Send key true");
  });

  it("checks states, and keeps them when widgets are renamed or removed", () => {
    const l = linkWindow();
    const bad = applyOps(l, [{ op: "setLayout", set: { states: [{ name: "x", show: ["ghost"], props: { btnSend: { tooltip: "hi" } } }], startState: "y" } }]).layout;
    const msgs = validate(bad).map((i) => i.message);
    expect(msgs).toEqual(expect.arrayContaining([expect.stringMatching(/shows "ghost", which doesn't exist/), expect.stringMatching(/startState "y"/), expect.stringMatching(/SetState changes only/)]));
    const renamed = applyOps(l, [{ op: "rename", id: "btnSend", to: "send" }]).layout;
    expect(renamed.states![1].props).toEqual({ send: { text: "Send again", disabled: true } });
    expect(renamed.states![2].hide).toEqual(["send"]);
    const { layout: removed, inverse } = applyOps(l, [{ op: "remove", id: "peer" }]);
    expect(removed.states![1].show).toEqual([]);
    expect(validate(removed)).toEqual([]);
    expect(applyOps(removed, inverse).layout).toEqual(l);
  });
});

describe("buttons", () => {
  it("draws and makes a selected button lit and a left-aligned one cut at its side", () => {
    const l = withWidgets(
      { id: "sortName", type: "Button", anchors: [{ point: "TOPLEFT", x: 12, y: -40 }], size: { w: 60, h: 22 }, props: { text: "A rather long name", justifyH: "LEFT", selected: true } },
    );
    const svg = renderSVG(l, { embedFont: false });
    expect(svg).toContain('fill="#ffd76a"');
    expect(svg).toMatch(/>A rat[^<]*\.\.\.<\/text>/);
    const run = runLua(l, `local fs = f.sortName:GetFontString(); print("BTN " .. tostring(f.sortName.lit) .. " " .. fs.justifyH .. " " .. #fs.points)`);
    expect(run.err).toBe("");
    expect(run.out).toContain("BTN true LEFT 2");
    expect(generateLua(l).layoutFile.text).toContain("f.sortName:LockHighlight()");
  });
});
