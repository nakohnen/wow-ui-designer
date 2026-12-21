import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer } from "../src/mcp.js";
import { ProjectStore } from "../src/store.js";
import { PNG_SIGNATURE, tempProject } from "./helpers.js";

type Content = { type: string; text?: string; data?: string; mimeType?: string };
const textOf = (r: any) => (r.content as Content[]).filter((c) => c.type === "text").map((c) => c.text).join("\n");

let client: Client;
let dir: string;
let store: ProjectStore;

beforeEach(async () => {
  dir = tempProject();
  store = new ProjectStore(dir);
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createMcpServer(store).connect(a);
  client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(b);
});
afterEach(async () => {
  await client.close();
});

const call = (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args });

describe("MCP tools", () => {
  it("lists the game frames and changes one of them", async () => {
    const cat = textOf(await call("catalog", {}));
    expect(cat).toContain('"type": "GameFrame"');
    expect(cat).toContain("- AuctionHouseFrame: The auction house");
    const gf = await call("game_frames", { name: "AuctionHouseFrame" });
    const spec = JSON.parse(textOf(gf))[0];
    expect(spec.addon).toBe("Blizzard_AuctionHouseUI");
    expect(spec.regions.map((r: { name: string }) => r.name)).toEqual(expect.arrayContaining(["content", "lastTab", "closeButton"]));
    expect((await call("game_frames", { name: "NoSuchFrame" })).isError).toBe(true);

    const made = await call("create_layout", { name: "AHTab", gameFrame: "AuctionHouseFrame" });
    expect(made.isError).toBeFalsy();
    expect(textOf(made)).toContain("auctionHouse GameFrame 800x538 at (16,116)");
    const ops = [
      { op: "add", widget: { id: "grip", type: "ResizeGrip", parent: "auctionHouse", anchors: [], props: {}, scripts: {} } },
      { op: "add", widget: { id: "tab", type: "GameTab", parent: "auctionHouse", anchors: [], props: { text: "Mine", selected: true }, scripts: {} } },
      { op: "add", widget: { id: "page", type: "Frame", parent: "tab", anchors: [], props: {}, scripts: {} } },
      {
        op: "add",
        widget: { id: "scan", type: "Button", parent: "auctionHouse", anchors: [{ point: "TOPLEFT", relativeTo: "auctionHouse", region: "lastTab", relativePoint: "TOPRIGHT", x: 4 }], props: { text: "Scan" }, scripts: {} },
      },
    ];
    const applied = await call("apply_ops", { name: "AHTab", ops });
    expect(applied.isError).toBeFalsy();
    expect(textOf(applied)).toContain("No issues.");
    const pic = await call("render", { name: "AHTab" });
    expect((pic.content as Content[]).some((c) => c.type === "image")).toBe(true);
    const lua = textOf(await call("generate_lua", { name: "AHTab" }));
    expect(lua).toContain('WhenFrameExists("AuctionHouseFrame", "Blizzard_AuctionHouseUI"');
    expect(lua).toContain("AddGameTab(f.auctionHouse");
    expect(lua).toContain('MakeRegion(f.auctionHouse, "Tabs.#last"');
  });

  it("builds a bag (ItemGrid) and an ItemSlot over MCP, binds their slot and drag scripts, renders and generates", async () => {
    const cat = textOf(await call("catalog", { type: "ItemGrid" }));
    expect(cat).toContain('"name": "slotSize"');
    expect(cat).toContain("OnSlotDragStart");
    expect((await call("create_layout", { name: "Bags" })).isError).toBeFalsy();
    const add = await call("add_widget", { name: "Bags", type: "ItemGrid", parent: "window", id: "bag", props: { sampleEmpty: 4 } });
    expect(add.isError).toBeFalsy();
    expect((await call("add_widget", { name: "Bags", type: "ItemSlot", parent: "window", id: "head", anchors: [{ point: "TOPLEFT", x: 12, y: -30 }], props: { emptyTexture: "Interface\\PaperDoll\\UI-PaperDoll-Slot-Head" } })).isError).toBeFalsy();
    for (const [id, script, handler] of [["bag", "OnSlotClick", "OnBagClick"], ["bag", "OnSlotDragStart", "OnBagDrag"], ["head", "OnReceiveDrag", "OnHeadDrop"]]) {
      expect((await call("set_script", { name: "Bags", id, script, handler })).isError).toBeFalsy();
    }
    expect(textOf(await call("validate", { name: "Bags" }))).toContain("No issues.");
    const pic = await call("render", { name: "Bags" });
    expect((pic.content as Content[]).some((c) => c.type === "image")).toBe(true);
    const lua = textOf(await call("generate_lua", { name: "Bags" }));
    expect(lua).toContain("MakeItemGrid(f.bag, { slotSize = 37, spacing = 4");
    expect(lua).toContain('click = "OnBagClick"');
    expect(lua).toContain('drag = "OnBagDrag"');
    expect(lua).toContain("MakeItemSlot(f.head");
    expect(lua).toContain('f.head:SetScript("OnReceiveDrag"');
    expect(lua).toContain("function H.OnBagDrag(self, slot, data, index, button)");
  });

  it("builds a Table, a Money and a Custom over MCP and renders without guides", async () => {
    const cat = textOf(await call("catalog", { type: "Table" }));
    expect(cat).toContain('"name": "columns"');
    expect((await call("create_layout", { name: "Deals" })).isError).toBeFalsy();
    const ops = [
      {
        op: "add",
        widget: { id: "deals", type: "Table", parent: "window", anchors: [], props: { columns: [{ key: "item", title: "Item", kind: "item" }, { key: "price", title: "Price", width: 90, kind: "money" }], sortColumn: "price" }, scripts: { OnSortChanged: { handler: "OnDealsSort" }, OnRowEnter: { handler: "OnDealEnter" } } },
      },
      { op: "add", widget: { id: "cash", type: "Money", parent: "window", anchors: [{ point: "BOTTOMLEFT", x: 12, y: 12 }], props: { money: 12345 }, scripts: {} } },
      { op: "add", widget: { id: "graph", type: "Custom", parent: "window", anchors: [{ point: "TOPLEFT", x: 12, y: -30 }], props: { builder: "DrawGraph", label: "graph" }, scripts: {} } },
    ];
    const applied = await call("apply_ops", { name: "Deals", ops });
    expect(textOf(applied)).toContain("No issues.");
    const pic = await call("render", { name: "Deals", guides: false });
    expect((pic.content as Content[]).some((c) => c.type === "image")).toBe(true);
    const gen = await call("generate_lua", { name: "Deals" });
    const lua = textOf(gen);
    expect(lua).toContain("MakeTable(f.deals");
    expect(lua).toContain('sort = "OnDealsSort"');
    expect(lua).toContain("function f.cash:SetMoney(copper)");
    expect(lua).toContain('Call(h, "DrawGraph", f.graph, f)');
    const bad = await call("apply_ops", { name: "Deals", ops: [{ op: "setProps", id: "deals", props: { columns: [{ key: "a b" }] } }] });
    expect(textOf(bad)).toMatch(/Lua identifiers/);
  });

  it("sets states over MCP and renders one", async () => {
    expect((await call("create_layout", { name: "Link" })).isError).toBeFalsy();
    const ops = [
      { op: "add", widget: { id: "none", type: "Text", parent: "window", anchors: [], props: { text: "None yet." }, scripts: {} } },
      { op: "add", widget: { id: "peer", type: "Text", parent: "window", anchors: [], props: { text: "Alt" }, scripts: {} } },
      { op: "setLayout", set: { states: [{ name: "alone", show: ["none"] }, { name: "linked", show: ["peer"] }], startState: "alone" } },
    ];
    expect(textOf(await call("apply_ops", { name: "Link", ops }))).toContain("No issues.");
    const pic = await call("render", { name: "Link", state: "linked", guides: false });
    expect(pic.isError).toBeFalsy();
    expect(textOf(await call("render", { name: "Link", state: "nope" }))).toMatch(/has no state "nope"; it has alone, linked/);
    expect(textOf(await call("generate_lua", { name: "Link" }))).toContain('f:SetState("alone")');
  });

  it("serves the guide with a section on the game's own windows", async () => {
    const r = await client.readResource({ uri: "designer://guide" });
    expect((r.contents[0] as { text: string }).text).toContain("## Changing the game's own windows");
    expect((r.contents[0] as { text: string }).text).toContain("## Lists, money and what the addon draws");
  });

  it("offers the contract's tools with descriptions and schemas", async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual(
      ["add_widget", "apply_ops", "catalog", "create_layout", "delete_layout", "game_frames", "generate_lua", "get_layout", "list_layouts", "oracle_answers", "oracle_ask", "oracle_check_layout", "redo", "remove_widget", "render", "set_script", "undo", "update_widget", "validate"].sort(),
    );
    const add = tools.find((t) => t.name === "add_widget")!;
    expect(add.description).toMatch(/y \(UP/);
    expect(add.inputSchema.required).toEqual(expect.arrayContaining(["name", "type", "parent"]));
  });

  it("creates a layout, adds widgets, renders and generates", async () => {
    const created = await call("create_layout", { name: "Bank", addon: "MyAddon", w: 320, h: 200 });
    expect(created.isError).toBeFalsy();
    const root = store.get("Bank").layout.root;
    expect(textOf(created)).toContain(root);

    const added = await call("add_widget", {
      name: "Bank", type: "Button", parent: root, id: "depositButton",
      anchors: [{ point: "BOTTOMRIGHT", x: -12, y: 12 }], size: { w: 100, h: 22 }, props: { text: "Deposit" },
    });
    expect(added.isError).toBeFalsy();
    expect(textOf(added)).toContain('depositButton Button "Deposit"');

    // Without an id one is made up.
    const auto = await call("add_widget", { name: "Bank", type: "Text", parent: root, props: { text: "Gold" } });
    expect(auto.isError).toBeFalsy();
    expect(Object.keys(store.get("Bank").layout.widgets)).toHaveLength(3);

    const upd = await call("update_widget", { name: "Bank", id: "depositButton", props: { text: "Put in" } });
    expect(textOf(upd)).toContain('"Put in"');

    const bound = await call("set_script", { name: "Bank", id: "depositButton", script: "OnClick", handler: "OnDepositClick" });
    expect(textOf(bound)).toContain("OnClick→OnDepositClick");

    const pic = await call("render", { name: "Bank", showIds: true });
    expect(pic.isError).toBeFalsy();
    const image = (pic.content as Content[]).find((c) => c.type === "image")!;
    expect(image.mimeType).toBe("image/png");
    expect([...Buffer.from(image.data!, "base64").subarray(0, 8)]).toEqual(PNG_SIGNATURE);
    expect(textOf(pic)).toContain("depositButton");

    const shown = await call("generate_lua", { name: "Bank" });
    expect(textOf(shown)).toContain("not written");
    expect(fs.existsSync(path.join(dir, "Bank.lua"))).toBe(false);

    const gen = await call("generate_lua", { name: "Bank", write: true });
    expect(gen.isError).toBeFalsy();
    expect(fs.existsSync(path.join(dir, "Bank.lua"))).toBe(true);
    const handlers = path.join(dir, "BankHandlers.lua");
    expect(fs.readFileSync(handlers, "utf8")).toContain("OnDepositClick");

    // Hand-written code survives; a new handler is appended.
    const mine = fs.readFileSync(handlers, "utf8") + "\n-- my own code\n";
    fs.writeFileSync(handlers, mine);
    await call("set_script", { name: "Bank", id: "depositButton", script: "OnEnter", handler: "OnDepositEnter" });
    await call("generate_lua", { name: "Bank", write: true });
    const after = fs.readFileSync(handlers, "utf8");
    expect(after).toContain("-- my own code");
    expect(after).toContain("OnDepositEnter");
    expect(after.startsWith(mine.trimEnd())).toBe(true);

    const list = await call("list_layouts");
    expect(textOf(list)).toContain("Bank (addon MyAddon): 3 widgets");

    const undo = await call("undo", { name: "Bank" });
    expect(undo.isError).toBeFalsy();
    expect(store.get("Bank").layout.widgets.depositButton.scripts.OnEnter).toBeUndefined();
  });

  it("applies raw ops and returns the issues", async () => {
    await call("create_layout", { name: "W" });
    const root = store.get("W").layout.root;
    const r = await call("apply_ops", {
      name: "W",
      ops: [
        { op: "add", widget: { id: "title", type: "Text", parent: root, anchors: [{ point: "TOP", y: -30 }], props: { text: "Hi" } } },
        { op: "add", widget: { id: "sub", type: "Text", parent: root, anchors: [{ point: "TOP", relativeTo: "missing", relativePoint: "BOTTOM" }] } },
      ],
    });
    expect(r.isError).toBeFalsy();
    expect(textOf(r)).toMatch(/error \[sub\]/);
    const v = await call("validate", { name: "W" });
    expect(textOf(v)).toMatch(/\[sub\]/);
    const g = await call("generate_lua", { name: "W", write: true });
    expect(g.isError).toBe(true);
    expect(textOf(g)).toMatch(/fix them before generating/);
  });

  it("answers mistakes with text the model can act on", async () => {
    const missing = await call("get_layout", { name: "Nope" });
    expect(missing.isError).toBe(true);
    expect(textOf(missing)).toMatch(/no layout named "Nope"/);

    await call("create_layout", { name: "W" });
    const dup = await call("create_layout", { name: "W" });
    expect(dup.isError).toBe(true);
    expect(textOf(dup)).toMatch(/already exists/);

    const badName = await call("create_layout", { name: "../../etc" });
    expect(badName.isError).toBe(true);
    expect(textOf(badName)).toMatch(/Lua identifier/);

    const badParent = await call("add_widget", { name: "W", type: "Button", parent: "ghost" });
    expect(badParent.isError).toBe(true);
    expect(textOf(badParent)).toMatch(/none of them/);

    const badType = await call("add_widget", { name: "W", type: "Spaceship", parent: "x" });
    expect(badType.isError).toBe(true);

    const nothing = await call("update_widget", { name: "W", id: store.get("W").layout.root });
    expect(textOf(nothing)).toMatch(/Nothing to change/);
  });

  it("describes the catalog and offers the design guide", async () => {
    const cat = await call("catalog", { type: "Button" });
    const specs = JSON.parse(textOf(cat));
    expect(specs[0].type).toBe("Button");
    const res = await client.readResource({ uri: "designer://guide" });
    expect((res.contents[0] as { text: string }).text).toMatch(/y grows UP/);
    const prompt = await client.getPrompt({ name: "design-window", arguments: { what: "a bank window" } });
    expect(JSON.stringify(prompt.messages)).toContain("a bank window");
  });
});

// The real thing over stdio: needs `npm run build` of the core and the server.
const here = path.dirname(fileURLToPath(import.meta.url));
const cli = path.resolve(here, "../dist/cli.js");
const coreBuilt = fs.existsSync(path.resolve(here, "../../core/dist/index.js")) && fs.existsSync(path.resolve(here, "../../core/dist/png.js"));
describe.skipIf(!fs.existsSync(cli) || !coreBuilt)("MCP over stdio (built CLI)", () => {
  it("creates a layout and renders it", async () => {
    const project = tempProject();
    const c = new Client({ name: "test", version: "1.0.0" });
    await c.connect(new StdioClientTransport({ command: process.execPath, args: [cli, "mcp", "--project", project], stderr: "ignore" }));
    try {
      const r = await c.callTool({ name: "create_layout", arguments: { name: "Stdio" } });
      expect(r.isError).toBeFalsy();
      expect(fs.existsSync(path.join(project, "Stdio.layout.json"))).toBe(true);
      const pic = await c.callTool({ name: "render", arguments: { name: "Stdio" } });
      expect((pic.content as Content[]).some((x) => x.type === "image")).toBe(true);
    } finally {
      await c.close();
    }
  });
});
