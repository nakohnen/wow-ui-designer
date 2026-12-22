// Tables, item rows, Custom widgets, money, and the text details that go
// with them (colour codes, inline textures, missing glyphs, fonts).
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CATALOG, DEFAULT_COLUMNS, tableColumns } from "../src/catalog.js";
import { FONTS, ICON, fontStyle, hasGlyph, measureText, parseRich } from "../src/font.js";
import { formatMoney, moneyText, parseItemSample, qualityColor } from "../src/money.js";
import { computeRects } from "../src/rects.js";
import { renderSVG } from "../src/svg.js";
import { placeColumns, tableGeometry } from "../src/table.js";
import { validate } from "../src/validate.js";
import { generateLua } from "../src/lua.js";
import { withWidgets } from "./helpers.js";
import { runLua } from "./luaRun.js";

const COLS = [
  { key: "item", title: "Item", kind: "item" },
  { key: "count", title: "Count", width: 50, justify: "RIGHT" },
  { key: "price", title: "Price", width: 110, justify: "RIGHT", kind: "money" },
];

function tableLayout(props: Record<string, unknown> = {}, scripts: Record<string, { handler: string }> = {}) {
  return withWidgets({
    id: "deals",
    type: "Table",
    anchors: [{ point: "TOPLEFT", x: 10, y: -30 }, { point: "BOTTOMRIGHT", x: -10, y: 10 }],
    props: { columns: COLS, ...props },
    scripts,
  });
}

describe("money and items", () => {
  it("formats copper as gold, silver and copper", () => {
    expect(formatMoney(1234567)).toBe("123|cffffd100g|r 45|cffc7c7cfs|r 67|cffeda55fc|r");
    expect(formatMoney(1234567, { short: true })).toBe("123|cffffd100g|r");
    expect(formatMoney(45607, { short: true })).toBe("4|cffffd100g|r 56|cffc7c7cfs|r");
    expect(formatMoney(0)).toBe("0|cffeda55fc|r");
    expect(formatMoney(-150)).toBe("-1|cffc7c7cfs|r 50|cffeda55fc|r");
    expect(formatMoney(10000, { coins: "icons" })).toBe("1|TInterface\\MoneyFrame\\UI-GoldIcon:0:0:2:0|t");
    expect(moneyText("12500")).toBe("1|cffffd100g|r 25|cffc7c7cfs|r");
    expect(moneyText("sold")).toBe("sold");
  });

  it("reads item samples and colours qualities", () => {
    expect(parseItemSample("Felcloth;3;12000")).toEqual({ name: "Felcloth", quality: 3, value: "12000", icon: "" });
    expect(parseItemSample("Plain")).toMatchObject({ name: "Plain", quality: 1 });
    expect(qualityColor(4)).toBe("#a335ee");
    expect(qualityColor(99)).toBe("#ffffff");
  });
});

describe("text in the drawing", () => {
  it("reads |c colours, |T textures and bars", () => {
    const r = parseRich("a|cffff0000bc|r d|TInterface\\Buttons\\Arrow-Up-Up:12:12|t||");
    expect(r.plain).toBe("abc d" + ICON + "|");
    expect(r.colors.slice(0, 4)).toEqual([undefined, "#ff0000", "#ff0000", undefined]);
    expect(r.icons).toEqual(["Interface\\Buttons\\Arrow-Up-Up"]);
  });

  it("measures textures as the font's size and glyphs it lacks as boxes", () => {
    expect(measureText("|TInterface\\Icons\\X:0|t", 12)).toBeCloseTo(12, 5);
    expect(hasGlyph("·")).toBe(true);
    expect(hasGlyph("▮")).toBe(false);
    expect(measureText("▮", 10)).toBeCloseTo(6, 5);
    expect(measureText("a|cffff0000b|r", 12)).toBeCloseTo(measureText("ab", 12), 5);
  });

  it("draws coloured parts in their colour, coins and arrows as shapes, missing glyphs as boxes", () => {
    const l = withWidgets(
      { id: "t1", type: "Text", props: { text: "Sort |cff00ff00green|r ▮ |TInterface\\Buttons\\Arrow-Down-Up:12:12|t" } },
      { id: "cash", type: "Money", anchors: [{ point: "TOPLEFT", x: 10, y: -40 }], props: { money: 1234567, coins: "icons" } },
    );
    const svg = renderSVG(l, { embedFont: false });
    expect(svg).toContain('fill="#00ff00">green</text>');
    expect(svg).toMatch(/<polygon[^>]*fill="#ffd100"/); // the arrow
    expect(svg).toContain('fill="#ffd100" stroke="#000000"'); // the gold coin
    expect(svg).toContain('fill="#eda55f" stroke="#000000"'); // the copper coin
    expect(validate(l)).toEqual([]);
  });

  it("knows the tester's missing fonts, and an unknown font is a warning drawn by its name", () => {
    expect(FONTS.GameFontDisableSmall.size).toBe(10);
    expect(FONTS.GameFontNormalHuge.size).toBe(20);
    expect(fontStyle("GameFontHighlightMedium")).toMatchObject({ color: "#ffffff", size: 14 });
    const l = withWidgets({ id: "t1", type: "Text", props: { font: "SystemFont_Shadow_Huge1" } });
    const issues = validate(l);
    expect(issues.filter((i) => i.level === "error")).toEqual([]);
    expect(issues.find((i) => i.level === "warning")?.message).toMatch(/doesn't know the font SystemFont_Shadow_Huge1/);
    expect(validate(withWidgets({ id: "t1", type: "Text", props: { font: "not a font" } }))[0].level).toBe("error");
  });

  it("doesn't cut a button's text (the template's text has no width: 30m stays 30m)", () => {
    const l = withWidgets({ id: "b30", type: "Button", size: { w: 34, h: 20 }, props: { text: "30m" } });
    const svg = renderSVG(l, { embedFont: false });
    expect(svg).toContain(">30m</text>");
    expect(svg).not.toContain("30...");
  });

  it("can leave out the guides of frames without a backdrop", () => {
    const l = withWidgets({ id: "box", type: "Frame", size: { w: 100, h: 50 } });
    expect(renderSVG(l, { embedFont: false })).toContain('stroke-dasharray="4 3"');
    expect(renderSVG(l, { embedFont: false, guides: false })).not.toContain('stroke-dasharray="4 3"');
  });
});

describe("Table in the designer", () => {
  it("is in the catalog with its columns", () => {
    expect(CATALOG.Table.scripts).toEqual(expect.arrayContaining(["OnRowUpdate", "OnRowClick", "OnRowEnter", "OnSortChanged"]));
    expect(tableColumns({ type: "Table", props: {} })).toHaveLength(DEFAULT_COLUMNS.length);
    expect(tableColumns({ type: "Table", props: { columns: [{ key: "a" }] } })[0]).toMatchObject({ kind: "text", justify: "LEFT", width: 0, sortable: true });
  });

  it("places fixed columns and shares the rest; the scroll bar sits beside the rows", () => {
    const cols = placeColumns(tableColumns({ type: "Table", props: { columns: COLS } }), 368);
    expect(cols.map((c) => [c.x, c.w])).toEqual([[0, 208], [208, 50], [258, 110]]);
    const l = tableLayout();
    const r = computeRects(l).deals;
    const g = tableGeometry(l.widgets.deals, r);
    expect(g.bar.x).toBe(r.x + r.w - 10);
    expect(g.rows.w + 2 + g.bar.w).toBe(r.w);
    expect(g.rows.y).toBe(r.y + 20);
    expect(g.visible).toBe(Math.floor((r.h - 20) / 18));
  });

  it("draws headings, the sort arrow and sample rows by column kind", () => {
    const l = tableLayout({ sortColumn: "price", sortDescending: true });
    const svg = renderSVG(l, { embedFont: false });
    expect(svg).toContain(">Item</text>");
    expect(svg).toContain(">Count</text>");
    expect(svg).toContain(">Price\u00a0</text>"); // its arrow follows (the space kept as a no-break space)
    expect(svg).toMatch(/<polygon[^>]*fill="#ffd100"/); // the sort arrow
    expect(svg).toContain('fill="#1eff00">Arcanite Bar</text>'); // an uncommon item's name
    expect(svg).toContain('fill="#ffd100">g</text>'); // a money cell's gold letter
    expect(svg).not.toContain("Row 1");
    expect(validate(l)).toEqual([]);
  });

  it("checks its columns and sort column", () => {
    const bad = (columns: unknown) => validate(tableLayout({ columns })).filter((i) => i.level === "error").map((i) => i.message);
    expect(bad([{ key: "a" }, { key: "a" }])[0]).toMatch(/is there twice/);
    expect(bad([{ key: "not ok" }])[0]).toMatch(/Lua identifiers/);
    expect(bad([{ key: "a", kind: "chart" }])[0]).toMatch(/kind must be one of/);
    expect(validate(tableLayout({ sortColumn: "nope" }))[0].message).toMatch(/sortColumn "nope"/);
  });
});

describe("item rows, Custom and Money", () => {
  it("draws a ScrollList's item rows with quality colours and values", () => {
    const l = withWidgets({ id: "prices", type: "ScrollList", size: { w: 260, h: 80 }, props: { rowStyle: "item", items: ["Felcloth;3;12000", "Linen Cloth;1;45"] } });
    const svg = renderSVG(l, { embedFont: false });
    expect(svg).toContain('fill="#0070dd">Felcloth</text>');
    expect(svg).toContain('fill="#ffffff">Linen Cloth</text>');
    expect(svg).toContain(">45</text>");
  });

  it("draws a Custom widget as a placeholder with its label", () => {
    const l = withWidgets({ id: "graph", type: "Custom", size: { w: 200, h: 100 }, props: { label: "price graph, drawn by the addon", builder: "DrawGraph" } });
    const svg = renderSVG(l, { embedFont: false });
    expect(svg).toContain("price graph, drawn by the addon");
    expect(svg).toContain("h.DrawGraph(frame)");
    expect(validate(l)).toEqual([]);
    expect(validate(withWidgets({ id: "g", type: "Custom" }))[0]).toMatchObject({ level: "warning" });
    expect(validate(withWidgets({ id: "g", type: "Custom", props: { builder: "1x" } }))[0]).toMatchObject({ level: "error" });
  });

  it("sizes a Money like a Text of its amount", () => {
    const l = withWidgets({ id: "cash", type: "Money", props: { money: 1234567 } });
    expect(computeRects(l).cash.w).toBeCloseTo(measureText(formatMoney(1234567), 10), 5);
  });
});

describe("Table, item rows, Custom and Money in Lua", () => {
  it("fills the rows by column key, sorts on a heading click, and tells the handlers", () => {
    const l = tableLayout({}, {
      OnRowUpdate: { handler: "OnDealUpdate" },
      OnRowClick: { handler: "OnDealClick" },
      OnRowEnter: { handler: "OnDealEnter" },
      OnSortChanged: { handler: "OnDealSort" },
    });
    const r = runLua(
      l,
      `
      local t = f.deals
      print("EMPTY " .. tostring(t.empty:IsShown()) .. " " .. t.empty:GetText() .. " " .. t.visible)
      local list = {}
      for i = 1, 40 do
        list[i] = { cells = { item = { name = "Item " .. i, quality = i % 5, icon = 134400 }, count = 41 - i }, price = i * 10000 }
      end
      t:SetData(list)
      local function row1() local c = t.rows[1].cells; return c.item.name:GetText() .. "|" .. c.count:GetText() .. "|" .. c.price:GetText() end
      print("FIRST " .. row1() .. " " .. tostring(t.empty:IsShown()) .. " " .. tostring(t.scrollBar:IsShown()))
      t.heads[2]:Click()
      print("SORTED " .. row1() .. " " .. t.heads[2].text:GetText())
      t.heads[2]:Click()
      print("AGAIN " .. row1())
      M.Fire(t.rows[1], "OnEnter")
      M.Fire(t.rows[1], "OnLeave")
      t.rows[2]:Click()
      print("MARK " .. tostring(t.rows[2].mark:IsShown()) .. " " .. tostring(t:GetSelected() == t.rows[2].item))
      local c = t.rows[1].cells.item.name.textColor
      print("COLOR " .. string.format("%.2f %.2f %.2f", c[1], c[2], c[3]))
      local _, _, cw = M.Resolve(t.rows[1].cells.price)
      local l1 = M.Resolve(t.rows[1].cells.price)
      local l0 = M.Resolve(t)
      print(string.format("PRICECELL %.2f %.2f", l1 - l0, cw))
      local before = t.visible
      f.window:SetSize(400, 500)
      print("GROWN " .. tostring(t.visible > before))
      `,
    );
    expect(r.err).toBe("");
    const g = tableGeometry(l.widgets.deals, computeRects(l).deals);
    expect(r.out).toContain(`EMPTY true Nothing to show. ${g.visible}`);
    expect(r.out).toContain("FIRST Item 1|40|1|cffffd100g|r false true");
    expect(r.out).toContain("CALL OnDealSort count false");
    expect(r.out).toContain("SORTED Item 40|1|40|cffffd100g|r Count |TInterface\\Buttons\\Arrow-Up-Up:12:12:0:-2|t");
    expect(r.out).toContain("CALL OnDealSort count true");
    expect(r.out).toContain("AGAIN Item 1|40|");
    expect(r.out).toMatch(/CALL OnDealEnter table: \S+ table: \S+ 1/);
    expect(r.out).toMatch(/CALL OnDealClick table: \S+ table: \S+ 2/);
    expect(r.out).toContain("CALL OnDealUpdate");
    expect(r.out).toContain("MARK true true");
    expect(r.out).toContain("COLOR 1.00 1.00 1.00"); // Item 1 has quality 1
    const price = g.columns[2];
    expect(r.out).toContain(`PRICECELL ${(price.x + 4).toFixed(2)} ${(price.w - 8).toFixed(2)}`);
    expect(r.out).toContain("GROWN true");
    const still = runLua(l);
    expect(still.err).toBe("");
    for (const k of ["x", "y", "w", "h"] as const) expect(still.rects.deals[k]).toBeCloseTo(computeRects(l).deals[k], 2);
  });

  it("starts sorted, leaves the sorting to the addon when told, and has no headings at height 0", () => {
    const l = tableLayout({ sortColumn: "price", sortDescending: true, sortsItself: false, headerHeight: 0 });
    const r = runLua(
      l,
      `
      f.deals:SetData({ { item = "B", price = 1 }, { item = "A", price = 2 } })
      print("ORDER " .. f.deals.rows[1].cells.item.name:GetText() .. " " .. tostring(f.deals:GetSort()) .. " " .. #f.deals.heads)
      `,
    );
    expect(r.err).toBe("");
    expect(r.out).toContain("ORDER B price 0");
  });

  it("shows item rows in a ScrollList, starts them from the layout's items", () => {
    const l = withWidgets({ id: "prices", type: "ScrollList", size: { w: 260, h: 80 }, props: { rowStyle: "item", items: ["Felcloth;3;12000", "Linen Cloth;1;sold"] } });
    const r = runLua(
      l,
      `
      local row = f.prices.rows[1]
      print("ITEM " .. row.name:GetText() .. " " .. row.value:GetText() .. " " .. string.format("%.2f", row.name.textColor[3]) .. " " .. f.prices.rows[2].value:GetText())
      `,
    );
    expect(r.err).toBe("");
    expect(r.out).toContain("ITEM Felcloth 1|cffffd100g|r 20|cffc7c7cfs|r 0.87 sold");
  });

  it("calls a Custom widget's builder with its frame and redraws on OnSizeChanged; Money sets its amount", () => {
    const l = withWidgets(
      { id: "graph", type: "Custom", anchors: [{ point: "TOPLEFT", x: 10, y: -30 }, { point: "BOTTOMRIGHT", x: -10, y: 40 }], props: { builder: "DrawGraph" }, scripts: { OnSizeChanged: { handler: "OnGraphSize" } } },
      { id: "cash", type: "Money", anchors: [{ point: "BOTTOMLEFT", x: 10, y: 10 }], props: { money: 1234567, short: true } },
    );
    const gen = generateLua(l);
    expect(gen.handlersFile.text).toContain("function H.DrawGraph(frame, f)");
    const r = runLua(
      l,
      `
      print("CASH " .. f.cash:GetText())
      f.cash:SetMoney(250)
      print("CASH2 " .. f.cash:GetText())
      f.window:SetSize(500, 400)
      `,
    );
    expect(r.err).toBe("");
    expect(r.out).toMatch(/CALL DrawGraph table: \S+ nil/); // (frame, f): f is the logged first argument
    expect(r.out).toContain("CASH 123|cffffd100g|r");
    expect(r.out).toContain("CASH2 2|cffc7c7cfs|r 50|cffeda55fc|r");
    expect(r.out).toContain("CALL OnGraphSize");
    const still = runLua(l);
    const want = computeRects(l);
    for (const id of ["graph", "cash"]) for (const k of ["x", "y", "w", "h"] as const) expect(still.rects[id][k], `${id}.${k}`).toBeCloseTo(want[id][k], 2);
  });

  it("builds the Deals example and places every widget like the designer", () => {
    const l = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "examples", "deals.layout.json"), "utf8"));
    expect(validate(l)).toEqual([]);
    const r = runLua(l, `print("ROWS " .. f.prices.rows[2].name:GetText() .. " " .. #f.deals.columns)`);
    expect(r.err).toBe("");
    expect(r.out).toContain("ROWS Arcanite Bar 5");
    const want = computeRects(l);
    for (const id of Object.keys(l.widgets)) for (const k of ["x", "y", "w", "h"] as const) expect(r.rects[id][k], `${id}.${k}`).toBeCloseTo(want[id][k], 2);
  });

  it("generates valid Lua 5.1 with no globals set", () => {
    const l = tableLayout({}, { OnRowEnter: { handler: "OnDealEnter" } });
    const text = generateLua(l).layoutFile.text;
    const r = spawnSync("luac5.1", ["-l", "-p", "-"], { input: text, encoding: "utf8" });
    expect(r.status).toBe(0);
    expect([...r.stdout.matchAll(/SETGLOBAL\s.*;\s*(\S+)/g)].map((m) => m[1])).toEqual([]);
  });
});
