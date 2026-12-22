// ItemSlot and ItemGrid: the game's item buttons and a bag of them, in the
// catalog, the geometry, the drawing and the generated Lua.
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { CATALOG, EMPTY_SLOT_TEXTURE, ITEM_SLOT_SIZE } from "../src/catalog.js";
import { computeRects } from "../src/rects.js";
import { renderSVG } from "../src/svg.js";
import { emptySlotLabel, itemGridGeometry, parseSlotSample } from "../src/itemGrid.js";
import { validate } from "../src/validate.js";
import { generateLua } from "../src/lua.js";
import { applyOps } from "../src/ops.js";
import { withWidgets } from "./helpers.js";
import { runLua } from "./luaRun.js";

function gridLayout(props: Record<string, unknown> = {}, scripts: Record<string, { handler: string }> = {}) {
  // 6 columns of 37, 4 apart, and the bar's 12: 254 wide; 3 rows: 125 high
  return withWidgets({
    id: "bag",
    type: "ItemGrid",
    anchors: [{ point: "TOPLEFT", x: 10, y: -30 }],
    size: { w: 254, h: 125 },
    props,
    scripts,
  });
}

describe("ItemSlot and ItemGrid in the designer", () => {
  it("are in the catalog with the game's slot size and their scripts", () => {
    expect(CATALOG.ItemSlot.defaultSize).toEqual({ w: ITEM_SLOT_SIZE, h: ITEM_SLOT_SIZE });
    expect(CATALOG.ItemSlot.scripts).toEqual(expect.arrayContaining(["OnClick", "OnEnter", "OnLeave", "OnDragStart", "OnDragStop", "OnReceiveDrag", "OnMouseUp"]));
    expect(CATALOG.ItemGrid.scripts).toEqual(expect.arrayContaining(["OnSlotClick", "OnSlotEnter", "OnSlotUpdate", "OnSlotDragStart", "OnSlotDragStop"]));
    expect(CATALOG.ItemGrid.props.find((p) => p.name === "slotSize")?.default).toBe(37);
    expect(CATALOG.ItemGrid.props.find((p) => p.name === "emptyTexture")?.default).toBe(EMPTY_SLOT_TEXTURE);
  });

  it("works out columns from the width (less the bar's room) and rows from the height", () => {
    const l = gridLayout();
    const r = computeRects(l).bag;
    const g = itemGridGeometry(l.widgets.bag, r);
    expect(g.columns).toBe(6); // (254 - 12 + 4) / 41
    expect(g.rows).toBe(3);
    expect(g.slot(0)).toEqual({ x: r.x, y: r.y, w: 37, h: 37 });
    expect(g.slot(g.columns)).toEqual({ x: r.x, y: r.y + 41, w: 37, h: 37 });
    expect(g.bar).toEqual({ x: r.x + r.w - 10, y: r.y, w: 10, h: r.h });
  });

  it("names an empty slot by its character-window texture", () => {
    expect(emptySlotLabel("Interface\\PaperDoll\\UI-PaperDoll-Slot-Head")).toBe("Head");
    expect(emptySlotLabel(EMPTY_SLOT_TEXTURE)).toBe("");
  });

  it("draws a slot's item: quality border, count and note; an empty slot by its texture's name", () => {
    const l = withWidgets(
      { id: "chest", type: "ItemSlot", anchors: [{ point: "TOPLEFT", x: 10, y: -30 }], props: { sample: "Breastplate;4;1", note: "66" } },
      { id: "ore", type: "ItemSlot", anchors: [{ point: "TOPLEFT", x: 60, y: -30 }], props: { sample: "Thorium Ore;1;20", selected: true } },
      { id: "head", type: "ItemSlot", anchors: [{ point: "TOPLEFT", x: 110, y: -30 }], props: { emptyTexture: "Interface\\PaperDoll\\UI-PaperDoll-Slot-Head" } },
    );
    expect(validate(l)).toEqual([]);
    const svg = renderSVG(l, { embedFont: false });
    expect(svg).toContain('stroke="#a335ee"'); // the epic border
    expect(svg).toContain(">66</text>");
    expect(svg).toContain(">20</text>");
    expect(svg).not.toContain(">1</text>"); // a count of one isn't shown
    expect(svg).toContain(">Head</text>");
    expect(svg).toContain('stroke="#ffd100" stroke-width="2"'); // selected
  });

  it("draws a grid of sample items, then empty slots, a scroll bar when they overflow, emptyText with none", () => {
    const fits = gridLayout({ samples: ["Felcloth;3;12", "Linen Cloth;1;5"], sampleRows: "samples", sampleEmpty: 2 });
    const svg = renderSVG(fits, { embedFont: false });
    expect(svg).toContain('stroke="#0070dd"');
    expect(svg).toContain(">12</text>");
    expect(svg).not.toContain('fill="#9a7d3e"'); // no scroll bar
    const over = renderSVG(gridLayout({ sampleRows: 40 }), { embedFont: false });
    expect(over).toContain('fill="#9a7d3e"');
    const none = renderSVG(gridLayout({ sampleRows: 0, emptyText: "No bags known yet." }), { embedFont: false });
    expect(none).toContain(">No bags known yet.</text>");
    expect(validate(gridLayout({ slotSize: 4 }))[0]).toMatchObject({ level: "error", widget: "bag" });
  });
});

describe("marking slots: ghost, arrow, pulse", () => {
  it("reads marks from a sample", () => {
    expect(parseSlotSample("Runecloth;1;20;;arrow=5,pulse")).toMatchObject({ name: "Runecloth", value: "20", arrow: "5", pulse: true });
    expect(parseSlotSample("Runecloth;1;5;;ghost")).toMatchObject({ ghost: true });
    expect(parseSlotSample("Runecloth;1;5;;arrow,left,note=bank")).toMatchObject({ arrow: true, arrowDir: "LEFT", note: "bank" });
    const plain = parseSlotSample("Runecloth;1;5");
    expect(plain.ghost).toBeUndefined();
    expect(plain.arrow).toBeUndefined();
  });

  it("draws a ghost faded, a pulse as a yellow border, an arrow with its text, in a slot and in a grid", () => {
    const l = withWidgets(
      { id: "a", type: "ItemSlot", anchors: [{ point: "TOPLEFT", x: 10, y: -30 }], props: { sample: "Runecloth;1;20", ghost: true } },
      { id: "b", type: "ItemSlot", anchors: [{ point: "TOPLEFT", x: 60, y: -30 }], props: { sample: "Runecloth;1;20", arrow: true, arrowText: "7", arrowDir: "LEFT", pulse: true } },
    );
    expect(validate(l)).toEqual([]);
    const svg = renderSVG(l, { embedFont: false });
    expect(svg).toContain('data-ghost="1"');
    expect(svg).toContain('data-pulse="1"');
    expect(svg).toContain('data-arrow="LEFT"');
    expect(svg).toContain(">7</text>");
    const grid = renderSVG(gridLayout({ samples: ["Felcloth;3;12;;ghost", "Linen Cloth;1;5;;arrow=3,pulse,note=bank"], sampleRows: "samples" }), { embedFont: false });
    expect(grid).toContain('data-ghost="1"');
    expect(grid).toContain('data-arrow="RIGHT"');
    expect(grid).toContain(">3</text>");
    expect(grid).toContain(">bank</text>");
    const none = renderSVG(gridLayout({ samples: ["Felcloth;3;12"], sampleRows: "samples" }), { embedFont: false });
    expect(none).not.toContain("data-ghost");
    expect(none).not.toContain("data-pulse");
    expect(none).not.toContain("data-arrow");
    const stray = withWidgets({ id: "c", type: "ItemSlot", anchors: [{ point: "TOPLEFT", x: 10, y: -30 }], props: { arrowText: "3" } });
    expect(validate(stray)[0]).toMatchObject({ level: "warning", widget: "c" });
  });

  it("in Lua: an ItemSlot's props set its marks; the methods change them", () => {
    const l = withWidgets({
      id: "slot", type: "ItemSlot", anchors: [{ point: "TOPLEFT", x: 10, y: -30 }],
      props: { ghost: true, arrow: true, arrowText: "5", arrowDir: "LEFT", pulse: true },
    });
    const r = runLua(
      l,
      `
      local s = f.slot
      print("MADE " .. tostring(s.ghost) .. " " .. tostring(s.icon:IsDesaturated()) .. " " .. s.icon:GetAlpha() .. " " .. tostring(s.arrow:IsShown()) .. " " .. s.arrowText:GetText() .. " " .. s.arrowDir .. " " .. table.concat(s.arrow.texCoord, ",") .. " " .. tostring(s.pulse:IsShown()) .. " " .. tostring(s.pulseAnim:IsPlaying()) .. " " .. s.pulseAnim.looping)
      s:SetGhost(false)
      s:SetArrow(true)
      s:SetPulse(false)
      print("OFF " .. tostring(s.icon:IsDesaturated()) .. " " .. s.icon:GetAlpha() .. " [" .. s.arrowText:GetText() .. "] " .. s.arrowDir .. " " .. tostring(s.pulse:IsShown()) .. " " .. tostring(s.pulseAnim:IsPlaying()))
      s:SetArrow(nil)
      print("NOARROW " .. tostring(s.arrow:IsShown()) .. " " .. tostring(s.arrowText:IsShown()))
      `,
    );
    expect(r.err).toBe("");
    expect(r.out).toContain("MADE true true 0.4 true 5 LEFT 1,0,0,1 true true BOUNCE");
    expect(r.out).toContain("OFF false 1 [] RIGHT false false");
    expect(r.out).toContain("NOARROW false false");
  });

  it("in Lua: an ItemGrid marks slots from its items' fields and clears them on empty slots", () => {
    const l = gridLayout();
    const r = runLua(
      l,
      `
      local b = f.bag
      b:SetData({ { icon = "a", count = 5, ghost = true }, { icon = "b", count = 9, arrow = 4, arrowDir = "LEFT", pulse = true, note = "bank" }, { icon = "c" } }, 2)
      local s1, s2, s3, e = b.slots[1], b.slots[2], b.slots[3], b.slots[4]
      print("G " .. tostring(s1.ghost) .. " " .. tostring(s1.arrow:IsShown()) .. " " .. tostring(s1.pulse:IsShown()))
      print("A " .. tostring(s2.ghost) .. " " .. s2.arrowText:GetText() .. " " .. s2.arrowDir .. " " .. tostring(s2.pulseAnim:IsPlaying()) .. " " .. s2.note:GetText())
      print("P " .. tostring(s3.ghost) .. " " .. tostring(s3.arrow:IsShown()) .. " " .. tostring(s3.pulse:IsShown()) .. " [" .. s3.note:GetText() .. "]")
      b:SetData({ { icon = "c" } }, 3)
      print("AFTER " .. tostring(b.slots[1].ghost) .. " " .. tostring(b.slots[2].pulse:IsShown()) .. " " .. tostring(b.slots[2].pulseAnim:IsPlaying()) .. " " .. tostring(b.slots[2].arrow:IsShown()))
      `,
    );
    expect(r.err).toBe("");
    expect(r.out).toContain("G true false false");
    expect(r.out).toContain("A false 4 LEFT true bank");
    expect(r.out).toContain("P false false false []");
    expect(r.out).toContain("AFTER false false false false");
  });
});

describe("ItemSlot and ItemGrid in Lua", () => {
  it("an ItemSlot shows an item, its count, quality border and note, and empties again", () => {
    const l = withWidgets({
      id: "slot", type: "ItemSlot", anchors: [{ point: "TOPLEFT", x: 10, y: -30 }],
      props: { emptyTexture: "Interface\\PaperDoll\\UI-PaperDoll-Slot-Head", note: "62" },
      scripts: { OnClick: { handler: "OnSlotClicked" }, OnReceiveDrag: { handler: "OnDropped" } },
    });
    const gen = generateLua(l);
    expect(gen.handlersFile.text).toContain("function H.OnDropped(self)");
    const r = runLua(
      l,
      `
      local s = f.slot
      print("EMPTY " .. tostring(s.empty:IsShown()) .. " " .. s.empty.texture .. " " .. tostring(s.icon:IsShown()) .. " " .. s.note:GetText())
      s:SetItem({ id = 12345, icon = "Interface\\\\Icons\\\\INV_Chest_Plate06", quality = 4 }, 1)
      print("ITEM " .. s.icon.texture .. " " .. tostring(s.border:IsShown()) .. " [" .. s.count:GetText() .. "] " .. tostring(s.empty:IsShown()))
      s:SetItem("Interface\\\\Icons\\\\INV_Ore_Thorium_02", 20, 1)
      print("STACK " .. s.count:GetText() .. " " .. tostring(s.border:IsShown()))
      s:SetSelected(true)
      print("MARK " .. tostring(s.mark:IsShown()))
      s:Clear()
      print("CLEAR " .. tostring(s.empty:IsShown()) .. " [" .. s.count:GetText() .. "] " .. tostring(s:GetItem()))
      s:Click()
      M.Fire(s, "OnReceiveDrag")
      `,
    );
    expect(r.err).toBe("");
    expect(r.out).toContain("EMPTY true Interface\\PaperDoll\\UI-PaperDoll-Slot-Head false 62");
    expect(r.out).toContain("ITEM Interface\\Icons\\INV_Chest_Plate06 true [] false");
    expect(r.out).toContain("STACK 20 false");
    expect(r.out).toContain("MARK true");
    expect(r.out).toContain("CLEAR true [] nil");
    expect(r.out).toContain("CALL OnSlotClicked");
    expect(r.out).toContain("CALL OnDropped");
    for (const k of ["x", "y", "w", "h"] as const) expect(r.rects.slot[k]).toBeCloseTo(computeRects(l).slot[k], 2);
  });

  it("an ItemGrid lays out slots like the designer, fills items then empty slots, scrolls by rows and tells the handlers", () => {
    const l = gridLayout({}, {
      OnSlotUpdate: { handler: "OnBagUpdate" },
      OnSlotClick: { handler: "OnBagClick" },
      OnSlotEnter: { handler: "OnBagEnter" },
      OnSlotDragStart: { handler: "OnBagDrag" },
      OnSlotDragStop: { handler: "OnBagDrop" },
    });
    const g = itemGridGeometry(l.widgets.bag, computeRects(l).bag);
    const r = runLua(
      l,
      `
      local b = f.bag
      print("SIZE " .. b.cols .. " " .. b.rows .. " " .. tostring(b.empty:IsShown()))
      local l0, b0, w0, h0 = M.Resolve(b)
      local l2, b2 = M.Resolve(b.slots[${g.columns + 1}])
      print(string.format("SLOT %.2f %.2f", l2 - l0, (b0 + h0) - (b2 + 37)))
      local items = {}
      for i = 1, 7 do items[i] = { key = "k" .. i, icon = "icon" .. i, count = i, quality = i % 5 } end
      b:SetData(items, 3)
      local shown, empties = 0, 0
      for _, s in ipairs(b.slots) do
        if s:IsShown() then shown = shown + 1; if s.index == nil then empties = empties + 1 end end
      end
      print("FILLED " .. shown .. " " .. empties .. " " .. tostring(b.empty:IsShown()) .. " " .. tostring(b.scrollBar:IsShown()))
      b.slots[2]:Click()
      print("PICKED " .. tostring(b:GetSelected() == items[2]) .. " " .. tostring(b.slots[2].mark:IsShown()))
      -- new tables with the same key stay marked
      local again = {}
      for i = 1, 7 do again[i] = { key = "k" .. i, icon = "icon" .. i, count = i } end
      b:SetData(again, 3)
      print("KEPT " .. tostring(b.slots[2].mark:IsShown()) .. " " .. tostring(b.slots[3].mark:IsShown()))
      M.Fire(b.slots[3], "OnEnter")
      M.Fire(b.slots[3], "OnLeave")
      M.Fire(b.slots[4], "OnDragStart", "LeftButton")
      M.Fire(b.slots[4], "OnDragStop")
      M.Fire(b.slots[${g.columns * g.rows}], "OnEnter") -- an empty slot: nothing
      local many = {}
      for i = 1, 40 do many[i] = { icon = "x", count = 1 } end
      b:SetData(many, 0)
      print("BAR " .. tostring(b.scrollBar:IsShown()) .. " " .. select(2, b.scrollBar:GetMinMaxValues()))
      b:SetOffset(1)
      print("OFFSET " .. b.slots[1].index)
      b:SetData({}, 0)
      print("NONE " .. tostring(b.empty:IsShown()) .. " " .. b.empty:GetText())
      `,
    );
    expect(r.err).toBe("");
    expect(r.out).toContain(`SIZE ${g.columns} ${g.rows} true`);
    expect(r.out).toContain("SLOT 0.00 41.00");
    expect(r.out).toContain(`FILLED 10 3 false false`);
    expect(r.out).toContain("PICKED true true");
    expect(r.out).toContain("KEPT true false");
    expect(r.out).toMatch(/CALL OnBagClick table: \S+ table: \S+ 2/);
    expect(r.out).toMatch(/CALL OnBagEnter table: \S+ table: \S+ 3/);
    expect(r.out).toMatch(/CALL OnBagDrag table: \S+ table: \S+ 4/);
    expect(r.out).toMatch(/CALL OnBagDrop table: \S+ table: \S+ 4/);
    expect(r.out.match(/CALL OnBagEnter/g)).toHaveLength(1);
    expect(r.out).toContain("CALL OnBagUpdate");
    const lastRow = Math.ceil(40 / g.columns) - g.rows;
    expect(r.out).toContain(`BAR true ${lastRow}`);
    expect(r.out).toContain(`OFFSET ${g.columns + 1}`);
    expect(r.out).toContain("NONE true Nothing to show.");
    for (const k of ["x", "y", "w", "h"] as const) expect(r.rects.bag[k]).toBeCloseTo(computeRects(l).bag[k], 2);
  });

  it("a state's selected lights an ItemSlot", () => {
    let l = withWidgets({ id: "slot", type: "ItemSlot", anchors: [{ point: "TOPLEFT", x: 10, y: -30 }] });
    l = applyOps(l, [{ op: "setLayout", set: { states: [{ name: "on", props: { slot: { selected: true } } }, { name: "off" }] } }]).layout;
    const r = runLua(l, `f:SetState("on"); print("ON " .. tostring(f.slot.mark:IsShown())); f:SetState("off"); print("OFF " .. tostring(f.slot.mark:IsShown()))`);
    expect(r.err).toBe("");
    expect(r.out).toContain("ON true");
    expect(r.out).toContain("OFF false");
  });

  it("generates valid Lua 5.1 with no globals set", () => {
    const l = gridLayout({}, { OnSlotClick: { handler: "OnBagClick" } });
    const text = generateLua(l).layoutFile.text;
    const r = spawnSync("luac5.1", ["-l", "-p", "-"], { input: text, encoding: "utf8" });
    expect(r.status).toBe(0);
    expect([...r.stdout.matchAll(/SETGLOBAL\s.*;\s*(\S+)/g)].map((m) => m[1])).toEqual([]);
  });
});
