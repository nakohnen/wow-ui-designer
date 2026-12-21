// Talks to the designer's local server: the JSON API over the project's
// layouts and the WebSocket that reports every change to a layout.
import type { Layout, Op } from "@wow-ui-designer/core";

export interface GenerateResult {
  /** Paths of the files the server wrote (as the server reports them). */
  paths: string[];
  raw: unknown;
}

export interface Api {
  listLayouts(): Promise<string[]>;
  getLayout(name: string): Promise<Layout>;
  putLayout(name: string, layout: Layout): Promise<void>;
  deleteLayout(name: string): Promise<void>;
  postOps(name: string, ops: Op[]): Promise<unknown>;
  generate(name: string): Promise<GenerateResult>;
}

/** A layout change pushed by the server. */
export interface LayoutMessage {
  type: "layout";
  name: string;
  layout: Layout | null;
  by?: string;
}

async function check(res: Response): Promise<Response> {
  if (res.ok) return res;
  let detail = "";
  try {
    const text = await res.text();
    try {
      const json = JSON.parse(text);
      detail = json.error ?? json.message ?? text;
    } catch {
      detail = text;
    }
  } catch {
    /* no body */
  }
  throw new Error(`${res.status} ${res.statusText}${detail ? ": " + detail : ""}`);
}

const enc = encodeURIComponent;

/** The list endpoint may answer with names or with objects carrying a name. */
export function namesFrom(body: unknown): string[] {
  const list = Array.isArray(body)
    ? body
    : body && typeof body === "object" && Array.isArray((body as { layouts?: unknown }).layouts)
      ? (body as { layouts: unknown[] }).layouts
      : [];
  return list
    .map((x) => (typeof x === "string" ? x : x && typeof x === "object" ? (x as { name?: string }).name : undefined))
    .filter((x): x is string => typeof x === "string")
    .sort((a, b) => a.localeCompare(b));
}

/** Paths in the generate answer, whatever shape it has. */
export function pathsFrom(body: unknown): string[] {
  const out: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === "string") {
      if (/\.(lua|toc)$/i.test(v) || v.includes("/")) out.push(v);
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(body);
  return out;
}

export function httpApi(base = ""): Api {
  const json = { "Content-Type": "application/json" };
  return {
    async listLayouts() {
      const res = await check(await fetch(`${base}/api/layouts`));
      return namesFrom(await res.json());
    },
    async getLayout(name) {
      const res = await check(await fetch(`${base}/api/layouts/${enc(name)}`));
      const body = await res.json();
      // Accept the layout itself or { layout }.
      return (body && body.layout && body.layout.widgets ? body.layout : body) as Layout;
    },
    async putLayout(name, layout) {
      await check(await fetch(`${base}/api/layouts/${enc(name)}`, { method: "PUT", headers: json, body: JSON.stringify(layout) }));
    },
    async deleteLayout(name) {
      await check(await fetch(`${base}/api/layouts/${enc(name)}`, { method: "DELETE" }));
    },
    async postOps(name, ops) {
      const res = await check(
        await fetch(`${base}/api/layouts/${enc(name)}/ops`, { method: "POST", headers: json, body: JSON.stringify({ ops }) }),
      );
      return res.json().catch(() => null);
    },
    async generate(name) {
      const res = await check(await fetch(`${base}/api/layouts/${enc(name)}/generate`, { method: "POST", headers: json, body: "{}" }));
      const raw = await res.json().catch(() => null);
      return { paths: pathsFrom(raw), raw };
    },
  };
}

/**
 * Keeps a WebSocket to the server open, reconnecting after a drop, and hands
 * every layout message to `onMessage`. Returns a function that closes it.
 */
export function connectLive(onMessage: (m: LayoutMessage) => void, onState?: (open: boolean) => void): () => void {
  let ws: WebSocket | null = null;
  let closed = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const open = () => {
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    ws = new WebSocket(`${proto}//${location.host}/ws`);
    ws.onopen = () => onState?.(true);
    ws.onmessage = (ev) => {
      try {
        const m = JSON.parse(String(ev.data));
        if (m && m.type === "layout" && typeof m.name === "string") onMessage(m);
      } catch {
        /* not ours */
      }
    };
    ws.onclose = () => {
      onState?.(false);
      if (!closed) retry = setTimeout(open, 1500);
    };
  };
  open();
  return () => {
    closed = true;
    clearTimeout(retry);
    ws?.close();
  };
}
