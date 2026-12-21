// Oracle: the Lua data parser, the question writer, reading the newest
// answers, and the layout comparison; end to end with the addon run in
// lua5.1 against the frame mock (addon/test/oracle_test.lua).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { generateLua, newLayout, applyOps, type Layout } from "@wow-ui-designer/core";
import {
  compareLayout,
  findAnswersFile,
  fontCalibration,
  luaHash,
  luaLiteral,
  parseLua,
  questionSets,
  readAnswersFile,
  readPreviews,
  readQuestions,
  writePreview,
  writeQuestions,
  type Answer,
} from "../src/oracle.js";
import { tempProject } from "./helpers.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../../..");
const ADDON = path.join(repo, "addon/Oracle");
const LUA_TEST = path.join(repo, "addon/test/oracle_test.lua");
const hasLua = spawnSync("lua5.1", ["-v"]).status === 0;

/** A scratch Oracle folder: the real TOC, nothing else. */
function scratchAddon(): string {
  const dir = path.join(tempProject(), "Oracle");
  fs.mkdirSync(dir);
  fs.copyFileSync(path.join(ADDON, "Oracle.toc"), path.join(dir, "Oracle.toc"));
  return dir;
}

function layoutWithButton(): Layout {
  let l = newLayout("Check");
  l = applyOps(l, [
    { op: "add", widget: { id: "save", type: "Button", parent: l.root, anchors: [{ point: "BOTTOMRIGHT", x: -16, y: 16 }], size: { w: 100, h: 22 }, props: { text: "Save" }, scripts: {} } },
    { op: "add", widget: { id: "box", type: "Frame", parent: l.root, anchors: [{ point: "TOPLEFT", x: 12, y: -30 }, { point: "BOTTOMRIGHT", relativeTo: "save", relativePoint: "TOPRIGHT", x: 0, y: 8 }], props: {}, scripts: {} } },
  ]).layout;
  return l;
}

describe("parseLua", () => {
  it("reads saved variables as the game writes them", () => {
    const t = `
ORACLE_DB = {
	["run"] = {
		["answers"] = {
			["font:GameFontNormal"] = {
				["texts"] = {
					{
						["text"] = "Say \\"hi\\"\\n\\226\\128\\166",
						["w"] = 31.5,
					}, -- [1]
				},
				["exists"] = true,
			},
		},
		["at"] = 1766300000,
		["empty"] = {
		},
	},
	["list"] = { "a", "b", nil, }, -- a comment
}
OTHER = 5
`;
    const r = parseLua(t, { bytes: true });
    const db = r.ORACLE_DB as any;
    expect(db.run.at).toBe(1766300000);
    expect(db.run.answers["font:GameFontNormal"].texts[0]).toEqual({ text: 'Say "hi"\n…', w: 31.5 });
    expect(db.run.answers["font:GameFontNormal"].exists).toBe(true);
    expect(db.run.empty).toEqual([]);
    expect(db.list).toEqual(["a", "b"]);
    expect(r.OTHER).toBe(5);
  });

  it("reads plain keys, long strings, negative numbers and mixed tables", () => {
    const r = parseLua(`X = { a = -1.5e2, [2] = [[long\nstring]], [1] = 0x10, b = { 1, 2; 3 } } --[[ c ]]`);
    expect(r.X).toEqual({ a: -150, "1": 16, "2": "long\nstring", b: [1, 2, 3] });
  });

  it("says where it fails", () => {
    expect(() => parseLua("X = { 1, ")).toThrow(/table doesn't end/);
    expect(() => parseLua("X = os.exit()")).toThrow(/line 1/);
  });
});

describe("writing questions", () => {
  it("writes data only, merges by id, and stamps each write anew", () => {
    const dir = scratchAddon();
    const a = writeQuestions(dir, [{ type: "frame", name: "AuctionHouseFrame", addon: "Blizzard_AuctionHouseUI" }], { now: 1_000_000 });
    expect(a.list.map((q) => q.id)).toEqual(["frame:AuctionHouseFrame"]);
    const b = writeQuestions(dir, [{ type: "font", font: "GameFontNormal", texts: ['"]] end os.exit(1) --', "Ünï\n"] }, { type: "frame", name: "AuctionHouseFrame", depth: 3 }], { now: 1_000_000 });
    expect(b.stamp).toBe(a.stamp + 1);
    expect(b.list.map((q) => q.id)).toEqual(["font:GameFontNormal", "frame:AuctionHouseFrame"]);
    expect(b.list[1]).toMatchObject({ depth: 3 });
    expect(readQuestions(dir)).toEqual(b);
    const c = writeQuestions(dir, [{ type: "global", names: ["EventUtil.ContinueOnAddOnLoaded"] }], { replace: true });
    expect(c.list).toHaveLength(1);
    expect(c.list[0].id).toMatch(/^global:/);
  });

  it("refuses what isn't a question", () => {
    const dir = scratchAddon();
    expect(() => writeQuestions(dir, [{ type: "eval", code: "print(1)" }])).toThrow(/Question 1/);
    expect(() => writeQuestions(dir, [{ type: "frame", name: "X; os.exit()" }])).toThrow(/Lua name/);
    expect(() => writeQuestions(dir, [{ type: "global", names: ["a..b"] }])).toThrow();
    expect(() => writeQuestions(path.join(dir, "nope"), [{ type: "frame", name: "X" }])).toThrow(/Oracle.toc/);
  });

  it.skipIf(!hasLua)("a hostile text stays a string when Lua loads the file", () => {
    const dir = scratchAddon();
    writeQuestions(dir, [{ type: "font", font: "GameFontNormal", texts: ['"] os.exit(3) --[[', "\\", "\u0000x", "]]"] }]);
    const lua = `local ns = {}; loadfile(${JSON.stringify(path.join(dir, "Questions.lua"))})("Oracle", ns)
for _, t in ipairs(ns.questions.list[1].texts) do io.write(#t, " ") end`;
    const r = spawnSync("lua5.1", ["-e", lua], { encoding: "utf8" });
    expect(r.status).toBe(0);
    expect(r.stdout.trim()).toBe("18 1 2 2");
  });

  it("keeps each layout's preview in Previews.lua", () => {
    const dir = scratchAddon();
    writePreview(dir, "One", "local _, ns = ...\nns.x = 1\n");
    writePreview(dir, "Two", "local _, ns = ...\nns.y = 2");
    writePreview(dir, "One", "local _, ns = ...\nns.x = 3");
    const p = readPreviews(dir);
    expect([...p.keys()]).toEqual(["One", "Two"]);
    expect(p.get("One")).toBe("local _, ns = ...\nns.x = 3");
  });

  it("has the ready-made sets, all valid questions", () => {
    const sets = questionSets();
    expect(Object.keys(sets).sort()).toEqual(["fonts", "gameFrames", "globals", "itemSlots", "templates"]);
    expect(sets.gameFrames.questions).toHaveLength(13);
    const dir = scratchAddon();
    for (const s of Object.values(sets)) writeQuestions(dir, s.questions);
    expect(readQuestions(dir).list.length).toBeGreaterThan(30);
  });
});

describe("reading answers", () => {
  it("finds the newest Oracle.lua of any account, and only that file", () => {
    const wow = tempProject();
    const sv = (acct: string, flavour = "") => path.join(wow, flavour, "WTF/Account", acct, "SavedVariables");
    fs.mkdirSync(sv("ONE"), { recursive: true });
    fs.mkdirSync(sv("TWO", "_forever_"), { recursive: true });
    fs.writeFileSync(path.join(sv("ONE"), "Oracle.lua"), "ORACLE_DB = { }");
    fs.writeFileSync(path.join(sv("ONE"), "Other.lua"), "SECRET = 1");
    fs.writeFileSync(path.join(sv("TWO", "_forever_"), "Oracle.lua"), 'ORACLE_DB = { ["run"] = { ["at"] = 5, ["state"] = "done", ["answers"] = { } } }');
    const old = new Date(Date.now() - 60_000);
    fs.utimesSync(path.join(sv("ONE"), "Oracle.lua"), old, old);
    const f = findAnswersFile(wow)!;
    expect(f.file).toContain("TWO");
    const a = readAnswersFile(f.file);
    expect(a.found && a.run).toMatchObject({ at: 5, state: "done", answers: {} });
    expect(findAnswersFile(path.join(wow, "nothing"))).toBeNull();
  });
});

describe("comparing", () => {
  it("lists widgets off by more than a unit, relative to the root", () => {
    const l = layoutWithButton();
    const sample = fs.readFileSync(path.join(here, "fixtures/oracle-answers.lua"), "latin1");
    const run = (parseLua(sample, { bytes: true }).ORACLE_DB as any).run;
    const c = compareLayout(l, run.answers["layout:Check"] as Answer);
    expect(c.compared).toBe(2);
    // the sample has the window 40 units further right (fine: places are
    // from the root), the button 2 units lower, the box missing
    expect(c.off).toEqual([
      { id: "save", what: "y", game: 2 + c.off[0].designer!, designer: c.off[0].designer, diff: 2 },
      { id: "box", what: "missing" },
    ]);
  });

  it("puts the game's text widths beside the designer's", () => {
    const cal = fontCalibration({ id: "font:GameFontNormal", type: "font", info: { size: 12 }, texts: [{ text: "Save", w: 20 }] } as Answer);
    expect(cal.known).toBe(true);
    expect(cal.texts[0].designer).toBeGreaterThan(0);
    expect(cal.ratio).toBeCloseTo(20 / cal.texts[0].designer, 2);
  });
});

describe.skipIf(!hasLua)("the addon, end to end in the mock", () => {
  it("answers the questions, and the layout lands where computeRects says", () => {
    const dir = scratchAddon();
    const l = layoutWithButton();
    const lua = generateLua(l).layoutFile.text;
    writePreview(dir, l.name, lua);
    writeQuestions(dir, [
      { type: "frame", name: "CharacterFrame", depth: 1 },
      { type: "frame", name: "AuctionHouseFrame", addon: "Blizzard_AuctionHouseUI", depth: 1 },
      { type: "frame", name: "NoSuchFrame" },
      { type: "template", template: "UIPanelButtonTemplate", frameType: "Button" },
      { type: "font", font: "GameFontNormal", texts: ["Save", "Auction House"] },
      { type: "global", names: ["EventUtil.ContinueOnAddOnLoaded", "NoSuch.Thing", "UISpecialFrames"] },
      { type: "atlas", names: ["auctionhouse-nav-button", "nope"] },
      { type: "texture", id: "texture:slots", paths: ["Interface\\PaperDoll\\UI-PaperDoll-Slot-Head", "Interface\\Nope\\Missing"] },
      { type: "object", id: "object:model", frameType: "PlayerModel", names: ["SetUnit", "NoSuchMethod"] },
      { type: "layout", id: "layout:Check", layout: l.name, root: l.root, hash: luaHash(lua), screenshot: true },
    ]);
    if (process.env.WRITE_ORACLE_FIXTURES) {
      const fx = path.join(repo, "addon/test/fixtures");
      fs.mkdirSync(fx, { recursive: true });
      for (const f of ["Questions.lua", "Previews.lua"]) fs.copyFileSync(path.join(dir, f), path.join(fx, f));
    }
    const out = path.join(path.dirname(dir), "Oracle.lua");
    const r = spawnSync("lua5.1", [LUA_TEST, dir, out], { encoding: "utf8" });
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
    const a = readAnswersFile(out);
    if (!a.found || !a.run) throw new Error("no run");
    const ans = a.run.answers;
    expect(a.run.state).toBe("done");
    expect(a.run.stamp).toBe(readQuestions(dir).stamp);
    expect(ans["frame:CharacterFrame"]).toMatchObject({ exists: true, description: { type: "Frame", name: "CharacterFrame", size: { w: 338, h: 424 } } });
    expect(JSON.stringify(ans["frame:CharacterFrame"])).toContain("<name>"); // the title had the character's name
    expect((ans["frame:AuctionHouseFrame"] as any).description.tabs.map((t: any) => t.text)).toEqual(["Buy", "Sell", "Auctions"]);
    expect(ans["frame:NoSuchFrame"]).toMatchObject({ exists: false });
    expect(ans["template:UIPanelButtonTemplate:Button"]).toMatchObject({ exists: true, frameType: "Button" });
    expect((ans["font:GameFontNormal"] as any).info).toMatchObject({ size: 12, file: "Fonts\\FRIZQT__.TTF" });
    expect((ans["font:GameFontNormal"] as any).texts).toEqual([{ text: "Save", w: 24, h: 12 }, { text: "Auction House", w: 78, h: 12 }]);
    const g = Object.values(ans).find((x) => x.type === "global") as any;
    expect(g.names).toEqual([
      { name: "EventUtil.ContinueOnAddOnLoaded", type: "function" },
      { name: "NoSuch.Thing", type: "nil" },
      { name: "UISpecialFrames", type: "table" },
    ]);
    const at = Object.values(ans).find((x) => x.type === "atlas") as any;
    expect(at.atlases[0]).toMatchObject({ name: "auctionhouse-nav-button", exists: true, width: 136 });
    expect(at.atlases[1]).toEqual({ name: "nope", exists: false });
    expect((ans["texture:slots"] as any).textures).toEqual([
      { path: "Interface\\PaperDoll\\UI-PaperDoll-Slot-Head", set: true, fileId: 136516, exists: true },
      { path: "Interface\\Nope\\Missing", set: true, exists: false },
    ]);
    expect(ans["object:model"]).toMatchObject({ exists: true, objectType: "PlayerModel", methods: [{ name: "SetUnit", type: "function" }, { name: "NoSuchMethod", type: "nil" }] });
    const lay = ans["layout:Check"];
    expect(lay.hash).toBe(luaHash(lua));
    expect((lay.screenshot as any).taken).toBe(true);
    const c = compareLayout(l, lay);
    expect(c.compared).toBe(3);
    expect(c.off).toEqual([]);
  });
});

describe.skipIf(!hasLua)("the MCP tools", () => {
  it("ask, the game answers, oracle_answers and oracle_check_layout read it", async () => {
    const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
    const { InMemoryTransport } = await import("@modelcontextprotocol/sdk/inMemory.js");
    const { createMcpServer } = await import("../src/mcp.js");
    const { ProjectStore } = await import("../src/store.js");
    const project = tempProject();
    const addon = scratchAddon();
    const wow = tempProject();
    const sv = path.join(wow, "WTF/Account/ACCT/SavedVariables");
    fs.mkdirSync(sv, { recursive: true });
    fs.writeFileSync(path.join(project, "designer.json"), JSON.stringify({ oracleAddon: addon, wowFolder: wow }));
    const store = new ProjectStore(project);
    store.put("Check", layoutWithButton(), "editor");
    const [a, b] = InMemoryTransport.createLinkedPair();
    await createMcpServer(store).connect(a);
    const client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(b);
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const r: any = await client.callTool({ name, arguments: args });
      return (r.content as { text?: string }[]).map((c) => c.text ?? "").join("\n");
    };
    const game = () => {
      const r = spawnSync("lua5.1", [LUA_TEST, addon, path.join(sv, "Oracle.lua")], { encoding: "utf8" });
      expect(r.stderr).toBe("");
    };

    expect(await call("oracle_answers")).toMatch(/No answers yet/);
    expect(await call("oracle_ask", { set: "globals" })).toMatch(/Asked 2 question\(s\).*\/reload/s);
    expect(await call("oracle_ask", { questions: [{ type: "font", font: "GameFontNormal", texts: ["Save"] }] })).toContain("3 question(s) wait");
    expect(await call("oracle_check_layout", { name: "Check" })).toMatch(/asked it to build and measure/);
    game();
    const answers = await call("oracle_answers", { ids: ["font:", "layout:Check"] });
    expect(answers).toContain("they answer the questions waiting now");
    expect(answers).toMatch(/calibration: game\/designer width/);
    expect(answers).toContain("Everything is where the designer puts it.");
    expect(await call("oracle_check_layout", { name: "Check" })).toContain("Everything is where the designer puts it.");
    // the layout changes: a new version is asked for
    store.applyOps("Check", [{ op: "update", id: "save", set: { size: { w: 120, h: 22 } } }], "editor");
    expect(await call("oracle_check_layout", { name: "Check" })).toMatch(/asked it to build/);
    expect(await call("oracle_answers")).toContain("older set of questions");
    expect(await call("oracle_answers")).not.toContain("ACCT");
    await client.close();

    // GET /api/oracle: the questions waiting and the last answers, no path into the game's folder
    const { serve } = await import("../src/http.js");
    const running = await serve(store, { port: 0, editorDir: path.join(project, "no-editor"), watch: false });
    try {
      const res = await fetch(`${running.url}/api/oracle`);
      const body = await res.text();
      expect(res.status).toBe(200);
      expect(body).not.toContain("ACCT");
      const st = JSON.parse(body);
      expect(st).toMatchObject({ addon: { present: true }, wowFolderSet: true, previews: ["Check"], answers: { found: true, state: "done", current: false } });
      expect(st.questions.ids).toContain("layout:Check");
    } finally {
      await running.close();
    }
  });
});
