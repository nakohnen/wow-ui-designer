// The local HTTP server: the editor's files, the JSON API over the project,
// the WebSocket that tells open editors about every change, and MCP over
// Streamable HTTP at /mcp. It listens on 127.0.0.1 only, and answers only
// requests addressed to localhost (against DNS rebinding from web pages).

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { WebSocketServer, type WebSocket } from "ws";
import { renderPNG, type RenderOptions } from "./core.js";
import { createMcpServer } from "./mcp.js";
import { UserError } from "./names.js";
import type { ChangeEvent, ProjectStore } from "./store.js";

export interface ServeOptions {
  port?: number;
  /** The editor's built files; default: packages/editor/dist next to this package. */
  editorDir?: string;
  /** Follow changes other processes make to the project files (default true). */
  watch?: boolean;
  /** Logs one line per notable event; default: nothing. */
  log?: (line: string) => void;
}

export interface RunningServer {
  url: string;
  port: number;
  server: http.Server;
  close(): Promise<void>;
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_EDITOR_DIR = path.resolve(HERE, "../../editor/dist");
const MAX_BODY = 5 * 1024 * 1024;
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
};

/** Starts the server on 127.0.0.1. Port 0 picks a free port (for tests). */
export async function serve(store: ProjectStore, opts: ServeOptions = {}): Promise<RunningServer> {
  const log = opts.log ?? (() => {});
  const editorDir = opts.editorDir ?? DEFAULT_EDITOR_DIR;
  const wss = new WebSocketServer({ noServer: true });

  const onChange = (ev: ChangeEvent) => {
    const msg = JSON.stringify({ type: "layout", name: ev.name, layout: ev.layout, by: ev.by, ...(ev.client ? { client: ev.client } : {}) });
    for (const client of wss.clients) if (client.readyState === client.OPEN) client.send(msg);
    log(`${ev.layout ? "changed" : "deleted"} ${ev.name} (by ${ev.by})`);
  };
  store.on("change", onChange);
  const onWarning = (w: string) => log(`warning: ${w}`);
  store.on("warning", onWarning);
  if (opts.watch !== false) store.watch();

  const server = http.createServer((req, res) => {
    handle(req, res).catch((e) => {
      log(`error: ${(e as Error).stack ?? e}`);
      if (!res.headersSent) sendJson(res, 500, { error: `Internal error: ${(e as Error).message}` });
      else res.end();
    });
  });

  async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (!isLocalRequest(req)) {
      sendJson(res, 403, { error: "Only requests to localhost are answered." });
      return;
    }
    const url = new URL(req.url ?? "/", "http://localhost");
    const p = url.pathname;
    if (p === "/mcp") return handleMcp(req, res);
    if (p === "/api" || p.startsWith("/api/")) {
      try {
        await handleApi(req, res, url);
      } catch (e) {
        if (e instanceof UserError) sendJson(res, e.status, { error: e.message, ...(e.issues ? { issues: e.issues } : {}) });
        else throw e;
      }
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      sendJson(res, 405, { error: "Method not allowed." });
      return;
    }
    serveStatic(editorDir, p, res, req.method === "HEAD");
  }

  async function handleApi(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void> {
    const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent); // ["api", ...]
    const method = req.method ?? "GET";
    const [, section, name, action, extra] = parts;

    if (section === "oracle" && parts.length === 2) {
      // asking the game: the questions waiting and the last answers (oracle.ts)
      if (method === "GET") return sendJson(res, 200, (await import("./oracle.js")).oracleStatus(store.dir));
      return notAllowed(res);
    }
    if (section === "project" && parts.length === 2) {
      if (method === "GET") return sendJson(res, 200, { config: store.config(), output: path.relative(store.dir, store.outputDir()) || "." });
      if (method === "PUT") {
        const body = (await readJson(req)) as { output?: unknown };
        return sendJson(res, 200, { config: store.setConfig({ output: body?.output as string | undefined }) });
      }
      return notAllowed(res);
    }
    if (section !== "layouts" || extra !== undefined) throw new UserError(`No such API: ${url.pathname}`, 404);

    if (name === undefined) {
      if (method === "GET") return sendJson(res, 200, { layouts: store.list() });
      if (method === "POST") {
        // Create a new layout: { name, addon?, w?, h? }.
        const body = (await readJson(req)) as { name?: string; addon?: string; w?: number; h?: number; gameFrame?: unknown; client?: unknown };
        return sendJson(res, 201, store.create(String(body?.name ?? ""), { addon: body?.addon, w: body?.w, h: body?.h, gameFrame: typeof body?.gameFrame === "string" && body.gameFrame ? (body.gameFrame as string) : undefined }, "editor", clientId(body?.client)));
      }
      return notAllowed(res);
    }

    if (action === undefined) {
      if (method === "GET") return sendJson(res, 200, store.get(name));
      if (method === "PUT") {
        const body = (await readJson(req)) as { layout?: unknown; client?: unknown };
        // Accepts { layout, client? } or the layout itself (a "client" key on it is taken off).
        const wrapped = body && typeof body === "object" && "layout" in body && !("widgets" in body);
        const client = clientId(body?.client);
        let layout: unknown = wrapped ? body.layout : body;
        if (!wrapped && layout && typeof layout === "object" && "client" in layout) {
          const { client: _drop, ...rest } = layout as Record<string, unknown>;
          layout = rest;
        }
        return sendJson(res, 200, store.put(name, layout, "editor", client));
      }
      if (method === "DELETE") {
        store.delete(name, "editor", clientId(url.searchParams.get("client")));
        return sendJson(res, 200, { deleted: name });
      }
      return notAllowed(res);
    }

    switch (action) {
      case "ops": {
        if (method !== "POST") return notAllowed(res);
        const body = (await readJson(req)) as { ops?: unknown; client?: unknown };
        if (!body || !Array.isArray(body.ops)) throw new UserError('Send { "ops": [ ... ], "client"?: "<tab id>" }.');
        return sendJson(res, 200, store.applyOps(name, body.ops, "editor", clientId(body.client)));
      }
      case "undo":
      case "redo": {
        if (method !== "POST") return notAllowed(res);
        const body = (await readJson(req, true)) as { client?: unknown } | undefined;
        const client = clientId(body?.client);
        return sendJson(res, 200, action === "undo" ? store.undo(name, "editor", client) : store.redo(name, "editor", client));
      }
      case "render.png": {
        if (method !== "GET") return notAllowed(res);
        const { layout } = store.get(name);
        const png = await renderPNG(layout, renderOptions(url.searchParams));
        res.writeHead(200, { "Content-Type": "image/png", "Content-Length": png.byteLength, "Cache-Control": "no-store" });
        res.end(Buffer.from(png));
        return;
      }
      case "generate": {
        if (method !== "POST") return notAllowed(res);
        const body = ((await readJson(req, true)) ?? {}) as { write?: boolean };
        const r = store.generate(name, { write: body.write !== false });
        return sendJson(res, 200, r);
      }
    }
    throw new UserError(`No such API: ${url.pathname}`, 404);
  }

  async function handleMcp(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (req.method !== "POST") {
      // Stateless: no server-sent stream and no sessions to end.
      res.writeHead(405, { "Content-Type": "application/json", Allow: "POST" });
      res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null }));
      return;
    }
    let body: unknown;
    try {
      body = await readJson(req);
    } catch (e) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32700, message: (e as Error).message }, id: null }));
      return;
    }
    // A fresh MCP server per request, all on the same project store.
    const mcp = createMcpServer(store);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => {
      void transport.close();
      void mcp.close();
    });
    await mcp.connect(transport);
    await transport.handleRequest(req, res, body);
  }

  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname !== "/ws" || !isLocalRequest(req)) {
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws: WebSocket) => {
      ws.send(JSON.stringify({ type: "hello", layouts: safeList(store) }));
      wss.emit("connection", ws, req);
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(opts.port ?? 4410, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  const port = (server.address() as { port: number }).port;

  return {
    url: `http://127.0.0.1:${port}`,
    port,
    server,
    async close() {
      store.off("change", onChange);
      store.off("warning", onWarning);
      store.close();
      for (const c of wss.clients) c.terminate();
      wss.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

// ---- helpers ---------------------------------------------------------------

/** An editor tab's id as sent with a change: a short string, else none. */
function clientId(v: unknown): string | undefined {
  return typeof v === "string" && v.length > 0 && v.length <= 128 ? v : undefined;
}

function safeList(store: ProjectStore) {
  try {
    return store.list();
  } catch {
    return [];
  }
}

/** Host (and, when sent, Origin) must name this machine: a web page elsewhere can't talk to us. */
function isLocalRequest(req: http.IncomingMessage): boolean {
  const host = req.headers.host;
  if (!host || !LOCAL_HOSTS.has(hostname(host))) return false;
  const origin = req.headers.origin;
  if (origin && origin !== "null") {
    try {
      if (!LOCAL_HOSTS.has(new URL(origin).hostname)) return false;
    } catch {
      return false;
    }
  }
  return true;
}

function hostname(host: string): string {
  if (host.startsWith("[")) return host.slice(0, host.indexOf("]") + 1);
  return host.split(":")[0];
}

function renderOptions(q: URLSearchParams): RenderOptions {
  const opts: RenderOptions = {};
  const scale = Number(q.get("scale"));
  if (q.has("scale") && Number.isFinite(scale)) opts.scale = Math.min(4, Math.max(0.25, scale));
  const ids = q.get("ids") ?? q.get("showIds");
  if (ids !== null) opts.showIds = ids !== "0" && ids !== "false";
  const only = q.get("only");
  if (only) opts.only = only;
  const hl = q.get("highlight");
  if (hl) opts.highlight = hl.split(",").filter(Boolean);
  const bg = q.get("background");
  if (bg === "dark" || bg === "checker" || bg === "none") opts.background = bg;
  const guides = q.get("guides");
  if (guides !== null) opts.guides = guides !== "0" && guides !== "false";
  const state = q.get("state");
  if (state) opts.state = state;
  return opts;
}

async function readJson(req: http.IncomingMessage, allowEmpty = false): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new UserError("The request body is too large.", 413);
    chunks.push(chunk as Buffer);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  if (!text.trim()) {
    if (allowEmpty) return undefined;
    throw new UserError("The request needs a JSON body.");
  }
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new UserError(`The body is not valid JSON: ${(e as Error).message}`);
  }
}

function sendJson(res: http.ServerResponse, status: number, data: unknown): void {
  const body = JSON.stringify(data);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(body);
}

function notAllowed(res: http.ServerResponse): void {
  sendJson(res, 405, { error: "Method not allowed." });
}

/** The editor's files, with index.html for any path that isn't a file (the editor routes itself). */
function serveStatic(root: string, urlPath: string, res: http.ServerResponse, head: boolean): void {
  const index = path.join(root, "index.html");
  if (!fs.existsSync(index)) {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(
      head
        ? undefined
        : `<!DOCTYPE html><meta charset="utf-8"><title>WoW UI Designer</title>` +
            `<p>The editor isn't built. Run <code>npm run build</code> in the repository, ` +
            `or run the editor's Vite dev server (see packages/server/README.md). The API is at <code>/api/layouts</code>.</p>`,
    );
    return;
  }
  let rel: string;
  try {
    rel = decodeURIComponent(urlPath);
  } catch {
    rel = "/";
  }
  const file = path.resolve(root, "." + path.posix.normalize("/" + rel));
  let target = index;
  if (file.startsWith(root + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) target = file;
  const type = MIME[path.extname(target).toLowerCase()] ?? "application/octet-stream";
  const data = fs.readFileSync(target);
  res.writeHead(200, {
    "Content-Type": type,
    "Content-Length": data.length,
    "Cache-Control": target === index ? "no-cache" : "public, max-age=3600",
  });
  res.end(head ? undefined : data);
}
