import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Layout } from "../src/types.js";
import { GAME_FRAMES, GAME_TAB, gameTabRects, regionRect } from "../src/gameFrames.js";
import { computeRects } from "../src/rects.js";
import { validate } from "../src/validate.js";
import { generateLua } from "../src/lua.js";
import { hitTest } from "../src/hit.js";
import { renderSVG } from "../src/svg.js";
import { applyOps } from "../src/ops.js";
import { newLayout } from "../src/model.js";
import { runLua } from "./luaRun.js";
import { withWidgets } from "./helpers.js";

const here = dirname(fileURLToPath(import.meta.url));
const ahTab = (): Layout => JSON.parse(readFileSync(join(here, "..", "..", "..", "examples", "ah-tab.layout.json"), "utf8"));

/** A layout on CharacterFrame with a grip and a tab holding a page with a button. */
function charTab(): Layout {
  const l = newLayout("CharTab", { gameFrame: "CharacterFrame", screen: { w: 1366, h: 768 } });
  return applyOps(l, [
    { op: "add", widget: { id: "grip", type: "ResizeGrip", parent: "character", anchors: [], props: { maxW: 600, maxH: 600 }, scripts: {} } },
    { op: "add", widget: { id: "tab", type: "GameTab", parent: "character", anchors: [], props: { text: "Mine" }, scripts: { OnTabSelected: { handler: "OnMine" } } } },
    { op: "add", widget: { id: "page", type: "Frame", parent: "tab", anchors: [], props: {}, scripts: {} } },
    { op: "add", widget: { id: "ok", type: "Button", parent: "page", anchors: [{ point: "TOPLEFT", x: 10, y: -10 }], props: {}, scripts: {} } },
  ]).layout;
}

describe("the game-frame catalog", () => {
  it("knows the frames asked for, with sizes, regions and tab systems", () => {
    for (const n of ["AuctionHouseFrame", "TradeFrame", "MerchantFrame", "CharacterFrame", "LootFrame", "MailFrame", "BankFrame", "GossipFrame", "QuestFrame", "FriendsFrame", "PlayerSpellsFrame", "ProfessionsFrame", "SettingsPanel"]) {
      const s = GAME_FRAMES[n];
      expect(s, n).toBeDefined();
      expect(s.size.w).toBeGreaterThan(0);
      expect(s.regions.some((r) => r.name === "content"), n).toBe(true);
      if (s.tabs.length && s.tabSystem !== "tabSystem") expect(s.regions.some((r) => r.name === "lastTab"), n).toBe(true);
    }
    expect(GAME_FRAMES.AuctionHouseFrame.addon).toBe("Blizzard_AuctionHouseUI");
    expect(GAME_FRAMES.AuctionHouseFrame.tabSystem).toBe("displayMode");
    expect(GAME_FRAMES.CharacterFrame.addon).toBeUndefined();
    expect(GAME_FRAMES.CharacterFrame.tabSystem).toBe("panelTemplates");
  });

  it("places regions on the frame", () => {
    const r = { x: 16, y: 116, w: 800, h: 538 };
    expect(regionRect(GAME_FRAMES.AuctionHouseFrame, "content", r)).toEqual({ x: 16, y: 156, w: 796, h: 471 });
    expect(regionRect(GAME_FRAMES.AuctionHouseFrame, "closeButton", r)).toEqual({ x: 792, y: 116, w: 24, h: 24 });
    const tabs = gameTabRects(GAME_FRAMES.AuctionHouseFrame, r);
    expect(tabs.map((t) => t.title)).toEqual(["Buy", "Sell", "Auctions"]);
    expect(regionRect(GAME_FRAMES.AuctionHouseFrame, "lastTab", r)).toEqual(tabs[2].rect);
    expect(tabs[0].rect.y).toBe(116 + 538 - GAME_TAB.overlap);
  });
});

describe("game frames in the model", () => {
  it("starts a layout on a game frame, where and as big as the game has it", () => {
    const l = newLayout("X", { gameFrame: "AuctionHouseFrame" });
    expect(l.root).toBe("auctionHouse");
    expect(l.widgets.auctionHouse.type).toBe("GameFrame");
    expect(computeRects(l).auctionHouse).toEqual({ x: 16, y: 116, w: 800, h: 538 });
    expect(validate(l)).toEqual([]);
  });

  it("puts tabs after the game's, grips at the bottom right, pages on the content", () => {
    const l = ahTab();
    expect(validate(l)).toEqual([]);
    const r = computeRects(l);
    const last = gameTabRects(GAME_FRAMES.AuctionHouseFrame, r.auctionHouse)[2].rect;
    expect(r.myTab.x).toBe(last.x + last.w + 3);
    expect(r.myTab.y).toBe(last.y);
    expect(r.grip).toEqual({ x: 16 + 800 - 2 - 16, y: 116 + 538 - 2 - 16, w: 16, h: 16 });
    expect(r.page).toEqual({ x: 16, y: 156, w: 796, h: 471 });
    // "$parent" of a tab's children is the game frame
    expect(r.heading.x).toBe(16 + 16);
  });

  it("anchors to a region", () => {
    const l = applyOps(newLayout("X", { gameFrame: "AuctionHouseFrame" }), [
      { op: "add", widget: { id: "b", type: "Button", parent: "auctionHouse", anchors: [{ point: "TOPLEFT", relativeTo: "auctionHouse", region: "lastTab", relativePoint: "TOPRIGHT", x: 10 }], props: {}, scripts: {} } },
    ]).layout;
    const r = computeRects(l);
    const last = gameTabRects(GAME_FRAMES.AuctionHouseFrame, r.auctionHouse)[2].rect;
    expect(r.b.x).toBe(last.x + last.w + 10);
    expect(r.b.y).toBe(last.y);
  });

  it("draws a tab's panel only while it's the chosen one", () => {
    const l = ahTab();
    const r = computeRects(l);
    expect(hitTest(l, r.btnScan.x + 2, r.btnScan.y + 2)).toBe("btnScan");
    const off = applyOps(l, [{ op: "setProps", id: "myTab", props: { selected: null } }]).layout;
    expect(hitTest(off, r.btnScan.x + 2, r.btnScan.y + 2)).toBe("auctionHouse");
    const svg = renderSVG(off);
    expect(svg).toContain("AuctionHouseFrame&apos;s own content");
    expect(svg).toContain("wudGameHatch");
    expect(renderSVG(l)).toContain("My Addon: prices");
  });

  it("checks where game widgets go", () => {
    const bad = withWidgets(
      { id: "t", type: "GameTab" },
      { id: "g", type: "GameFrame", props: { frame: "PlayerSpellsFrame" } },
      { id: "x", type: "Button", anchors: [{ point: "TOP", relativeTo: "g", region: "nowhere" }] },
    );
    const l2 = applyOps(bad, [{ op: "add", widget: { id: "t2", type: "GameTab", parent: "g", anchors: [], props: {}, scripts: {} } }]).layout;
    const msgs = validate(l2).filter((i) => i.level === "error").map((i) => `${i.widget}: ${i.message}`);
    expect(msgs.some((m) => m.startsWith("t: A GameTab goes directly on a GameFrame"))).toBe(true);
    expect(msgs.some((m) => m.startsWith("t2:") && m.includes("TabSystem"))).toBe(true);
    expect(msgs.some((m) => m.startsWith("x:") && m.includes('no region "nowhere"'))).toBe(true);
    const grip = withWidgets({ id: "tabs", type: "Tabs" });
    const g2 = applyOps(grip, [{ op: "add", widget: { id: "gr", type: "ResizeGrip", parent: "tabs", anchors: [], props: {}, scripts: {} } }]).layout;
    expect(validate(g2).some((i) => i.widget === "gr" && i.level === "error")).toBe(true);
  });

  it("refuses anchors between two game frames' additions", () => {
    const l = applyOps(newLayout("X"), [
      { op: "add", widget: { id: "ah", type: "GameFrame", parent: "window", anchors: [], props: { frame: "AuctionHouseFrame" }, scripts: {} } },
      { op: "add", widget: { id: "cf", type: "GameFrame", parent: "window", anchors: [], props: { frame: "CharacterFrame" }, scripts: {} } },
      { op: "add", widget: { id: "a", type: "Button", parent: "ah", anchors: [], props: {}, scripts: {} } },
      { op: "add", widget: { id: "b", type: "Button", parent: "cf", anchors: [{ point: "TOP", relativeTo: "a" }], props: {}, scripts: {} } },
    ]).layout;
    expect(validate(l).some((i) => i.widget === "b" && i.message.includes("built at different times"))).toBe(true);
  });
});

describe("the anchor rules match the game", () => {
  it("TOPLEFT plus RIGHT keeps the top and takes the height from the text (AH Broadcast's stats lines)", () => {
    const l = withWidgets({
      id: "line",
      type: "Text",
      anchors: [{ point: "TOPLEFT", x: 10, y: -52 }, { point: "RIGHT", x: -12 }],
      props: { text: "Median 1g 20s", font: "GameFontHighlightSmall" },
    });
    const r = computeRects(l);
    expect(r.line.y).toBe(r.window.y + 52);
    expect(r.line.x).toBe(r.window.x + 10);
    expect(r.line.w).toBe(400 - 10 - 12);
    expect(r.line.h).toBeLessThan(20);
    const got = runLua(l);
    expect(got.err).toBe("");
    for (const k of ["x", "y", "w", "h"] as const) expect(got.rects.line[k]).toBeCloseTo(r.line[k], 2);
  });

  it("a frame on LEFT and RIGHT keeps its height and centre; TOP and BOTTOM still stretch", () => {
    const l = withWidgets(
      { id: "bar", type: "Frame", anchors: [{ point: "LEFT", x: 4 }, { point: "RIGHT", x: -4 }], size: { h: 20 } },
      { id: "col", type: "Frame", anchors: [{ point: "TOP", y: -30 }, { point: "BOTTOM", y: 10 }], size: { w: 50 } },
    );
    const r = computeRects(l);
    expect(r.bar).toEqual({ x: r.window.x + 4, y: r.window.y + 140, w: 392, h: 20 });
    expect(r.col.h).toBe(260);
    const got = runLua(l);
    for (const id of ["bar", "col"]) for (const k of ["x", "y", "w", "h"] as const) expect(got.rects[id][k], `${id}.${k}`).toBeCloseTo(r[id][k], 2);
  });

  it("Tabs take a row height of their own", () => {
    const l = withWidgets({ id: "tabs", type: "Tabs", anchors: [{ point: "TOPLEFT", x: 0, y: -30 }, { point: "BOTTOMRIGHT" }], props: { tabHeight: 32 } });
    const l2 = applyOps(l, [{ op: "add", widget: { id: "p1", type: "Frame", parent: "tabs", anchors: [], props: {}, scripts: {} } }]).layout;
    const r = computeRects(l2);
    expect(r.p1.y).toBe(r.tabs.y + 32);
    const got = runLua(l2);
    expect(got.err).toBe("");
    expect(got.rects.p1.y).toBeCloseTo(r.p1.y, 2);
  });
});

describe("generated Lua on the game's frames", () => {
  const game = "M.InstallGame()";

  it("waits for the auction house, then builds the additions once, where the designer puts them", () => {
    const l = ahTab();
    const r = runLua(
      l,
      `
      print("BEFORE " .. tostring(f.auctionHouse) .. " " .. tostring(f.myTab) .. " " .. tostring(AuctionHouseFrame))
      M.LoadAddOn("Blizzard_UIPanels_Game")
      print("STILL " .. tostring(f.myTab))
      M.LoadAddOn("Blizzard_AuctionHouseUI")
      print("AFTER " .. tostring(f.auctionHouse == AuctionHouseFrame) .. " " .. tostring(#(AuctionHouseFrame.designerTabs or {})))
      M.FireEvent("ADDON_LOADED", "Blizzard_AuctionHouseUI")
      print("ONCE " .. tostring(#AuctionHouseFrame.designerTabs))
      f.myTab:Click()
      `,
      undefined,
      game,
    );
    expect(r.err).toBe("");
    expect(r.lines).toContain("BEFORE nil nil nil");
    expect(r.lines).toContain("STILL nil");
    expect(r.lines).toContain("AFTER true 1");
    expect(r.lines).toContain("ONCE 1");
    expect(r.out).toContain("CALL OnAuctionHouseReady");
    const want = computeRects(l);
    for (const id of ["auctionHouse", "grip", "page", "heading", "itemList", "btnScan", "statusLine"]) {
      for (const k of ["x", "y", "w", "h"] as const) expect(r.rects[id]?.[k], `${id}.${k}`).toBeCloseTo(want[id][k], 2);
    }
  });

  it("works without EventUtil (an ADDON_LOADED watcher)", () => {
    const r = runLua(
      ahTab(),
      `
      M.LoadAddOn("SomethingElse")
      print("STILL " .. tostring(f.myTab))
      M.LoadAddOn("Blizzard_AuctionHouseUI")
      print("BUILT " .. tostring(f.myTab ~= nil) .. " " .. tostring(#AuctionHouseFrame.designerTabs))
      `,
      undefined,
      "M.InstallGame({ eventUtil = false })",
    );
    expect(r.err).toBe("");
    expect(r.lines).toContain("STILL nil");
    expect(r.lines).toContain("BUILT true 1");
  });

  it("switches between the added tab and the auction house's own tabs, both ways", () => {
    const r = runLua(
      ahTab(),
      `
      M.LoadAddOn("Blizzard_AuctionHouseUI")
      local ah = AuctionHouseFrame
      local function state(tag)
        print(tag .. " panel=" .. tostring(f.myTab.panel:IsShown()) .. " browse=" .. tostring(ah.BrowseResultsFrame:IsShown())
          .. " sell=" .. tostring(ah.ItemSellFrame:IsShown()) .. " mine=" .. tostring(f.myTab.tabSelected)
          .. " buy=" .. tostring(ah.Tabs[1].tabSelected) .. " title=" .. tostring(ah:GetTitleText():GetText()))
      end
      state("START")
      f.myTab:Click()
      state("MINE")
      ah.Tabs[2]:Click()
      state("SELL")
      f.myTab:Click()
      ah:Hide()
      ah:Show()
      state("REOPEN")
      `,
      undefined,
      game,
    );
    expect(r.err).toBe("");
    expect(r.lines).toContain("START panel=false browse=true sell=false mine=false buy=true title=Auction House");
    expect(r.lines).toContain("MINE panel=true browse=false sell=false mine=true buy=false title=My Addon: prices");
    expect(r.out).toMatch(/CALL OnMyTabSelected 4 table/);
    expect(r.lines).toContain("SELL panel=false browse=false sell=true mine=false buy=false title=Auction House");
    expect(r.lines).toContain("REOPEN panel=false browse=true sell=false mine=false buy=true title=Auction House");
  });

  it("joins LibAHTab when it's there, as Auctionator's and AH Broadcast's tabs do", () => {
    const r = runLua(
      ahTab(),
      `
      local lib = M.InstallLibAHTab()
      M.LoadAddOn("Blizzard_AuctionHouseUI")
      print("LIB " .. #lib.tabs .. " " .. tostring(lib:GetButton("AHTab.myTab") == f.myTab) .. " " .. tostring(AuctionHouseFrame.designerTabs))
      f.myTab:Click()
      print("SHOWN " .. tostring(f.myTab.panel:IsShown()) .. " " .. tostring(AuctionHouseFrame.BrowseResultsFrame:IsShown()))
      AuctionHouseFrame.Tabs[1]:Click()
      print("BACK " .. tostring(f.myTab.panel:IsShown()) .. " " .. tostring(AuctionHouseFrame.BrowseResultsFrame:IsShown()))
      `,
      undefined,
      game,
    );
    expect(r.err).toBe("");
    expect(r.lines).toContain("LIB 1 true nil");
    expect(r.lines).toContain("SHOWN true false");
    expect(r.lines).toContain("BACK false true");
    expect(r.out).toContain("CALL OnMyTabSelected");
  });

  it("resizes the game frame within its bounds and keeps the size", () => {
    const r = runLua(
      ahTab(),
      `
      MyAddonUISizes = nil
      M.LoadAddOn("Blizzard_AuctionHouseUI")
      local ah = AuctionHouseFrame
      ah:SetUserPlaced(true)
      M.Fire(f.grip, "OnMouseDown", "LeftButton")
      print("SIZING " .. tostring(ah.sizingFrom) .. " " .. table.concat(ah.bounds, ","))
      M.DragSizeTo(ah, 5000, 5000)
      M.Fire(f.grip, "OnMouseUp", "LeftButton")
      print("BIG " .. ah:GetWidth() .. "x" .. ah:GetHeight() .. " placed=" .. tostring(ah:IsUserPlaced()))
      print("KEPT " .. table.concat(MyAddonUISizes["AHTab.grip"], "x"))
      M.Fire(f.grip, "OnMouseDown", "LeftButton")
      M.DragSizeTo(ah, 100, 100)
      M.Fire(f.grip, "OnMouseUp", "LeftButton")
      print("SMALL " .. ah:GetWidth() .. "x" .. ah:GetHeight())
      MyAddonUISizes["AHTab.grip"] = { 900, 600 }
      ah:Hide(); ah:SetSize(800, 538); ah:Show()
      print("BACK " .. ah:GetWidth() .. "x" .. ah:GetHeight())
      `,
      undefined,
      game,
    );
    expect(r.err).toBe("");
    // the smallest is the game's own size; the largest reaches the screen's right and bottom edges
    expect(r.lines).toContain("SIZING BOTTOMRIGHT 800,538,1350,652");
    expect(r.lines).toContain("BIG 1350x652 placed=false");
    expect(r.lines).toContain("KEPT 1350x652");
    expect(r.lines).toContain("SMALL 800x538");
    expect(r.lines).toContain("BACK 900x600");
    expect(r.out).toContain("CALL OnAuctionHouseResized");
  });

  it("joins a PanelTemplates tab row (CharacterFrame) and hides and gives back its content", () => {
    const l = charTab();
    expect(validate(l).filter((i) => i.level === "error")).toEqual([]);
    const r = runLua(
      l,
      `
      local cf = CharacterFrame
      local function state(tag)
        print(tag .. " n=" .. cf.numTabs .. " sel=" .. cf.selectedTab .. " panel=" .. tostring(f.tab.panel:IsShown())
          .. " doll=" .. tostring(PaperDollFrame:IsShown()) .. " rep=" .. tostring(ReputationFrame:IsShown())
          .. " mine=" .. tostring(f.tab.tabSelected) .. " t1=" .. tostring(CharacterFrameTab1.tabSelected))
      end
      print("NAMED " .. tostring(CharacterFrameTab4 == f.tab) .. " " .. f.tab:GetID())
      state("START")
      f.tab:Click()
      state("MINE")
      CharacterFrameTab2:Click()
      state("REP")
      f.tab:Click()
      cf:Hide()
      state("CLOSED")
      f.tab:Click()
      PanelTemplates_SetTab(cf, 1)
      state("CODE")
      `,
      undefined,
      game,
    );
    expect(r.err).toBe("");
    expect(r.lines).toContain("NAMED true 4");
    expect(r.lines).toContain("START n=4 sel=1 panel=false doll=true rep=false mine=false t1=true");
    expect(r.lines).toContain("MINE n=4 sel=4 panel=true doll=false rep=false mine=true t1=false");
    expect(r.lines).toContain("REP n=4 sel=2 panel=false doll=false rep=true mine=false t1=false");
    expect(r.lines).toContain("CLOSED n=4 sel=4 panel=false doll=false rep=true mine=true t1=false");
    expect(r.lines).toContain("CODE n=4 sel=1 panel=false doll=false rep=true mine=false t1=true");
    expect(r.out).toContain("CALL OnMine");
    const want = computeRects(l);
    for (const id of ["grip", "page", "ok"]) for (const k of ["x", "y", "w", "h"] as const) expect(r.rects[id][k], `${id}.${k}`).toBeCloseTo(want[id][k], 2);
  });

  it("an own window anchored to a late game frame is placed once that exists", () => {
    const l = applyOps(newLayout("Side"), [
      { op: "add", widget: { id: "ah", type: "GameFrame", parent: "window", anchors: [{ point: "TOPLEFT", relativeTo: "UIParent", x: 16, y: -116 }], props: { frame: "AuctionHouseFrame" }, scripts: {} } },
      { op: "update", id: "window", set: { anchors: [{ point: "TOPLEFT", relativeTo: "ah", relativePoint: "TOPRIGHT", x: 4 }] } },
    ]).layout;
    expect(validate(l).filter((i) => i.level === "error")).toEqual([]);
    const r = runLua(
      l,
      `
      print("POINTS " .. f.window:GetNumPoints())
      M.LoadAddOn("Blizzard_AuctionHouseUI")
      print("POINTS " .. f.window:GetNumPoints())
      `,
      undefined,
      game,
    );
    expect(r.err).toBe("");
    expect(r.lines).toContain("POINTS 0");
    expect(r.lines).toContain("POINTS 1");
    const want = computeRects(l);
    for (const k of ["x", "y", "w", "h"] as const) expect(r.rects.window[k]).toBeCloseTo(want.window[k], 2);
  });

  it("keeps globals out, the SavedVariables table aside", () => {
    const gen = generateLua(ahTab());
    expect(gen.layoutFile.text).toContain('WhenFrameExists("AuctionHouseFrame", "Blizzard_AuctionHouseUI", function(game)');
    expect(gen.layoutFile.text).toContain("EventUtil.ContinueOnAddOnLoaded");
    expect(gen.layoutFile.text).not.toMatch(/AuctionHouseFrame:/);
  });
});
