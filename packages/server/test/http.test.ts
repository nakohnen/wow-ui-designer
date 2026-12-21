import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { serve, type RunningServer } from "../src/http.js";
import { ProjectStore } from "../src/store.js";
import { PNG_SIGNATURE, tempProject, until, wait } from "./helpers.js";

let running: RunningServer | undefined;
const sockets: WebSocket[] = [];
afterEach(async () => {
  for (const s of sockets.splice(0)) s.terminate();
  await running?.close();
  running = undefined;
});

async function start(dir = tempProject(), editorDir?: string) {
  const store = new ProjectStore(dir);
  running = await serve(store, { port: 0, editorDir: editorDir ?? path.join(dir, "no-editor") });
  return { dir, store, url: running.url };
}

async function api(url: string, method = "GET", body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const type = res.headers.get("content-type") ?? "";
  return { status: res.status, data: type.includes("json") ? await res.json() : await res.arrayBuffer() };
}

/** A WebSocket client that collects the layout messages it gets. */
async function listen(url: string) {
  const ws = new WebSocket(url.replace("http", "ws") + "/ws");
  sockets.push(ws);
  const messages: any[] = [];
  ws.on("message", (m) => {
    const msg = JSON.parse(m.toString());
    if (msg.type === "layout") messages.push(msg);
  });
  await new Promise((r) => ws.once("open", r));
  return messages;
}

describe("HTTP API", () => {
  it("creates, reads, changes, renders, generates and deletes a layout", async () => {
    const { url, dir } = await start();
    expect((await api(`${url}/api/layouts`)).data).toEqual({ layouts: [] });

    const created = await api(`${url}/api/layouts`, "POST", { name: "Main", addon: "MyAddon" });
    expect(created.status).toBe(201);
    const root = created.data.layout.root;

    const got = await api(`${url}/api/layouts/Main`);
    expect(got.status).toBe(200);
    expect(got.data.layout.addon).toBe("MyAddon");
    expect(Array.isArray(got.data.issues)).toBe(true);

    const ops = await api(`${url}/api/layouts/Main/ops`, "POST", {
      ops: [{ op: "add", widget: { id: "ok", type: "Button", parent: root, anchors: [{ point: "BOTTOMRIGHT", x: -10, y: 10 }], props: { text: "OK" }, scripts: {} } }],
    });
    expect(ops.status).toBe(200);
    expect(ops.data.layout.widgets.ok.props.text).toBe("OK");
    expect(ops.data.canUndo).toBe(true);

    const undo = await api(`${url}/api/layouts/Main/undo`, "POST");
    expect(undo.data.layout.widgets.ok).toBeUndefined();
    await api(`${url}/api/layouts/Main/redo`, "POST");

    // PUT the whole layout back with a change.
    const layout = (await api(`${url}/api/layouts/Main`)).data.layout;
    layout.addon = "Renamed";
    const put = await api(`${url}/api/layouts/Main`, "PUT", layout);
    expect(put.data.layout.addon).toBe("Renamed");

    const png = await api(`${url}/api/layouts/Main/render.png?scale=2&ids=1`);
    expect(png.status).toBe(200);
    expect([...new Uint8Array(png.data as ArrayBuffer).slice(0, 8)]).toEqual(PNG_SIGNATURE);

    const gen = await api(`${url}/api/layouts/Main/generate`, "POST", {});
    expect(gen.status).toBe(200);
    expect(gen.data.files.map((f: any) => f.status)).toEqual(["written", "written"]);
    expect(fs.existsSync(path.join(dir, "Main.lua"))).toBe(true);

    expect((await api(`${url}/api/layouts/Main`, "DELETE")).data).toEqual({ deleted: "Main" });
    expect((await api(`${url}/api/layouts/Main`)).status).toBe(404);
  });

  it("creates a layout on a game frame", async () => {
    const { url } = await start();
    const created = await api(`${url}/api/layouts`, "POST", { name: "AHTab", gameFrame: "AuctionHouseFrame" });
    expect(created.status).toBe(201);
    const l = created.data.layout;
    expect(l.widgets[l.root]).toMatchObject({ type: "GameFrame", props: { frame: "AuctionHouseFrame" }, size: { w: 800, h: 538 } });
    const bad = await api(`${url}/api/layouts`, "POST", { name: "Bad", gameFrame: "not a name" });
    expect(bad.status).toBe(400);
  });

  it("answers errors as JSON the editor can show", async () => {
    const { url } = await start();
    const bad = await api(`${url}/api/layouts/..%2Fetc`);
    expect(bad.status).toBe(400);
    expect(bad.data.error).toMatch(/not a valid layout name/);
    await api(`${url}/api/layouts`, "POST", { name: "W" });
    const dup = await api(`${url}/api/layouts`, "POST", { name: "W" });
    expect(dup.status).toBe(409);
    const op = await api(`${url}/api/layouts/W/ops`, "POST", { ops: [{ op: "remove", id: "ghost" }] });
    expect(op.status).toBe(400);
    expect(op.data.error).toMatch(/none of them/);
    const notJson = await fetch(`${url}/api/layouts/W/ops`, { method: "POST", body: "{" });
    expect(notJson.status).toBe(400);
  });

  it("answers only requests addressed to localhost", async () => {
    const { url } = await start();
    const port = new URL(url).port;
    const status = await new Promise<number>((resolve) => {
      http.get({ host: "127.0.0.1", port, path: "/api/layouts", headers: { Host: "evil.example:80" } }, (res) => resolve(res.statusCode ?? 0));
    });
    expect(status).toBe(403);
    const fromPage = await fetch(`${url}/api/layouts`, { headers: { Origin: "http://evil.example" } });
    expect(fromPage.status).toBe(403);
  });

  it("serves the editor's files, with index.html for other paths", async () => {
    const dir = tempProject();
    const editor = path.join(dir, "editor-dist");
    fs.mkdirSync(path.join(editor, "assets"), { recursive: true });
    fs.writeFileSync(path.join(editor, "index.html"), "<!DOCTYPE html><title>editor</title>");
    fs.writeFileSync(path.join(editor, "assets", "app.js"), "console.log(1)");
    const { url } = await start(dir, editor);
    const js = await fetch(`${url}/assets/app.js`);
    expect(js.headers.get("content-type")).toMatch(/javascript/);
    expect(await js.text()).toBe("console.log(1)");
    expect(await (await fetch(`${url}/some/route`)).text()).toContain("<title>editor</title>");
    // No way out of the editor folder.
    expect(await (await fetch(`${url}/..%2F..%2Fpackage.json`)).text()).toContain("<title>editor</title>");
  });
});

describe("WebSocket /ws", () => {
  it("broadcasts every change with who made it", async () => {
    const { url, store } = await start();
    const a = await listen(url);
    const b = await listen(url);
    await api(`${url}/api/layouts`, "POST", { name: "W" });
    store.applyOps("W", [{ op: "setLayout", set: { addon: "ViaMcp" } }], "mcp");
    await api(`${url}/api/layouts/W`, "DELETE");
    for (const msgs of [a, b]) {
      await until(() => msgs.length >= 3);
      expect(msgs.map((m) => [m.name, m.by, m.layout === null])).toEqual([
        ["W", "editor", false],
        ["W", "mcp", false],
        ["W", "editor", true],
      ]);
      expect(msgs[1].layout.addon).toBe("ViaMcp");
    }
  });
});

describe("editor tab ids", () => {
  it("echoes the client id of ops, PUT and undo in broadcasts; MCP changes carry none", async () => {
    const { url, store } = await start();
    const msgs = await listen(url);
    const created = await api(`${url}/api/layouts`, "POST", { name: "W", client: "tabA" });
    const root = created.data.layout.root;
    await api(`${url}/api/layouts/W/ops`, "POST", {
      client: "tabA",
      ops: [{ op: "add", widget: { id: "b", type: "Button", parent: root, anchors: [], props: { text: "X", tooltip: "tip" }, scripts: {} } }],
    });
    // null in setProps removes a prop.
    const removed = await api(`${url}/api/layouts/W/ops`, "POST", { client: "tabB", ops: [{ op: "setProps", id: "b", props: { tooltip: null } }] });
    expect(removed.status).toBe(200);
    expect("tooltip" in removed.data.layout.widgets.b.props).toBe(false);
    const layout = removed.data.layout;
    await api(`${url}/api/layouts/W`, "PUT", { layout, client: "tabC" });
    await api(`${url}/api/layouts/W`, "PUT", { ...layout, client: "tabD" }); // a "client" key on the layout itself
    expect("client" in store.get("W").layout).toBe(false);
    await api(`${url}/api/layouts/W/undo`, "POST", { client: "tabE" });
    store.applyOps("W", [{ op: "setLayout", set: { addon: "Y" } }], "mcp");
    await until(() => msgs.length >= 7);
    expect(msgs.map((m) => m.client ?? null)).toEqual(["tabA", "tabA", "tabB", "tabC", "tabD", "tabE", null]);
    expect("client" in msgs[6]).toBe(false);
  });
});

describe("watching the project folder", () => {
  it("broadcasts changes another process writes, and not our own writes twice", async () => {
    const { url, dir } = await start();
    const msgs = await listen(url);
    // Our own write: exactly one message.
    await api(`${url}/api/layouts`, "POST", { name: "Own" });
    await wait(300);
    expect(msgs.map((m) => `${m.name}:${m.by}`)).toEqual(["Own:editor"]);

    // Another process (an `mcp` over stdio) writes through its own store.
    const other = new ProjectStore(dir);
    other.create("FromStdio", { addon: "Elsewhere" }, "mcp");
    await until(() => msgs.find((m) => m.name === "FromStdio"));
    other.applyOps("Own", [{ op: "setLayout", set: { addon: "Changed" } }], "mcp");
    const changed = await until(() => msgs.find((m) => m.name === "Own" && m.by === "file"));
    expect(changed.layout.addon).toBe("Changed");
    other.delete("FromStdio", "mcp");
    await until(() => msgs.find((m) => m.name === "FromStdio" && m.layout === null));
    await wait(200);
    // One message per outside change, none for the temp files.
    expect(msgs.map((m) => `${m.name}:${m.by}:${m.layout ? "l" : "x"}`)).toEqual(["Own:editor:l", "FromStdio:file:l", "Own:file:l", "FromStdio:file:x"]);
  });

  it("ignores files that aren't valid layouts", async () => {
    const { url, dir } = await start();
    const msgs = await listen(url);
    fs.writeFileSync(path.join(dir, "Junk.layout.json"), "{");
    fs.writeFileSync(path.join(dir, "notes.txt"), "hello");
    await wait(300);
    expect(msgs).toEqual([]);
  });
});

describe("MCP over Streamable HTTP", () => {
  it("lists tools and changes the layout seen by open editors", async () => {
    const { url } = await start();
    const msgs = await listen(url);
    const client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`)));
    const tools = (await client.listTools()).tools.map((t) => t.name);
    expect(tools).toEqual(expect.arrayContaining(["create_layout", "add_widget", "render", "generate_lua"]));
    const r = await client.callTool({ name: "create_layout", arguments: { name: "Llm" } });
    expect(r.isError).toBeFalsy();
    await until(() => msgs.find((m) => m.name === "Llm" && m.by === "mcp"));
    await client.close();
  });
});
