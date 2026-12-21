// Oracle: asking the game. The designer's own development tool to settle
// what only the game knows (window sizes, fonts and text widths, templates,
// what exists on this client) and to check generated layouts against it.
//
// WoW has no sockets, so it goes through files:
//   - questions: written into the Oracle addon's folder (addon/Oracle in
//     this repo, linked into the game's AddOns) as Questions.lua, pure data;
//     layouts to check as Previews.lua (their generated Lua, each wrapped in
//     a function the addon calls when a layout question names it);
//   - answers: the addon writes them into ORACLE_DB, which the game saves to
//     WTF/Account/<account>/SavedVariables/Oracle.lua at /reload or logout.
//     Only that file is read, never the other saved variables, and its path
//     (with the account's name) isn't shown anywhere.
// The loop: ask, /reload in the game (Oracle answers), /reload again (the
// game saves them), read.

import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import * as z from "zod/v4";
import { FONTS, GAME_FRAMES, computeRects, generateLua, measureText, validate, type Layout, type Rect } from "@wow-ui-designer/core";
import { UserError } from "./names.js";
import type { ProjectStore } from "./store.js";

// ---------------------------------------------------------------------------
// questions

const name = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "a Lua name");
const path_ = z.string().max(120).regex(/^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/, "a name or a dotted path of names");
const qid = z.string().max(64).regex(/^[A-Za-z0-9_.:-]+$/, "letters, digits, _ . : -").optional().describe("The question's id; made from its type and subject when left out. Asking again with the same id replaces the question.");

export const questionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("frame"), id: qid, name: name.describe("A global frame's name, e.g. AuctionHouseFrame."),
    addon: z.string().regex(/^[A-Za-z0-9_-]+$/).optional().describe("Load this load-on-demand addon first, e.g. Blizzard_AuctionHouseUI."),
    depth: z.number().int().min(0).max(4).optional().describe("Levels of child frames to describe (default 1); regions are always listed."),
    show: z.boolean().optional().describe("Open it (ShowUIPanel) while it's measured, then close it."),
  }).describe("A game frame: exists?, size, scale, strata, level, anchors, shown, regions and children (names, types, sizes, anchors, textures, texts and fonts)."),
  z.object({
    type: z.literal("template"), id: qid, template: name.describe("e.g. UIPanelButtonTemplate."),
    frameType: z.enum(["Frame", "Button", "CheckButton", "EditBox", "Slider", "StatusBar", "ScrollFrame"]).optional().describe("Default Frame."),
    depth: z.number().int().min(0).max(4).optional(),
  }).describe("A frame made from a template off-screen, described like a frame."),
  z.object({
    type: z.literal("font"), id: qid, font: name.describe("A font object, e.g. GameFontNormal."),
    texts: z.array(z.string().max(300)).max(200).optional().describe("Texts to measure in it (width and height each)."),
  }).describe("A font object's file, size, flags, colour and shadow, and the widths of texts in it."),
  z.object({ type: z.literal("global"), id: qid, names: z.array(path_).min(1).max(200).describe("e.g. EventUtil.ContinueOnAddOnLoaded.") })
    .describe("Whether globals exist and their type (and value for numbers, strings, booleans)."),
  z.object({ type: z.literal("atlas"), id: qid, names: z.array(z.string().max(120).regex(/^[\w.\- ]+$/)).min(1).max(200) })
    .describe("C_Texture.GetAtlasInfo for each atlas name."),
  z.object({ type: z.literal("texture"), id: qid, paths: z.array(z.string().max(200).regex(/^[\w.\- \\/]+$/)).min(1).max(200).describe("e.g. Interface\\PaperDoll\\UI-PaperDoll-Slot-Head.") })
    .describe("Whether texture files exist on this client: each path set on a hidden texture, its file id read back (exists: a file id other than 0)."),
  z.object({
    type: z.literal("object"), id: qid,
    frameType: z.enum(["Frame", "Button", "CheckButton", "EditBox", "Slider", "StatusBar", "ScrollFrame", "Model", "PlayerModel", "DressUpModel", "CinematicModel", "ModelScene", "Cooldown", "GameTooltip"]),
    names: z.array(name).min(1).max(200).describe("Method names, e.g. SetUnit, SetPortraitZoom."),
  }).describe("A frame of that type, made once and hidden: which of the names are its methods (their type)."),
  z.object({
    type: z.literal("layout"), id: qid, layout: name, root: name,
    rootIsGame: z.boolean().optional(), open: name.optional(), openAddon: z.string().regex(/^[A-Za-z0-9_-]+$/).optional(),
    delay: z.number().min(0).max(10).optional(), keep: z.boolean().optional(), screenshot: z.boolean().optional(),
    hash: z.string().max(40).optional(),
  }).describe("Builds a layout from Previews.lua and measures its frames (use oracle_check_layout rather than asking this by hand)."),
  z.object({ type: z.literal("screenshot"), id: qid, delay: z.number().min(0).max(10).optional() })
    .describe("A screenshot of the screen as it is (its time comes back; the file is in the game's Screenshots folder)."),
]);

export type Question = z.infer<typeof questionSchema> & { id: string };

export interface QuestionFile {
  stamp: number;
  list: Question[];
}

/** An id for a question that has none: its type and what it asks about. */
export function defaultId(q: z.infer<typeof questionSchema>): string {
  switch (q.type) {
    case "frame": return `frame:${q.name}`;
    case "template": return `template:${q.template}${q.frameType && q.frameType !== "Frame" ? `:${q.frameType}` : ""}`;
    case "font": return `font:${q.font}`;
    case "layout": return `layout:${q.layout}`;
    case "screenshot": return "screenshot";
    case "texture": return `texture:${createHash("sha1").update(q.paths.join(",")).digest("hex").slice(0, 8)}`;
    case "object": return `object:${q.frameType}:${createHash("sha1").update(q.names.join(",")).digest("hex").slice(0, 8)}`;
    case "global":
    case "atlas": return `${q.type}:${createHash("sha1").update(q.names.join(",")).digest("hex").slice(0, 8)}`;
  }
}

// ---------------------------------------------------------------------------
// where things are

const here = path.dirname(fileURLToPath(import.meta.url));
/** addon/Oracle in this repo (from packages/server/src or packages/server/dist). */
export const DEFAULT_ADDON_DIR = path.resolve(here, "../../../addon/Oracle");
/** The ready-made question sets. */
export const QUESTION_SETS_DIR = path.resolve(here, "../../../addon/questions");

export interface OracleConfig {
  /** The Oracle addon's folder (where questions and previews are written). */
  addonDir: string;
  /** The game's folder (holding WTF/, or _forever_/WTF/ and the like); undefined: not set. */
  wowFolder?: string;
}

/**
 * Where the addon and the game are: designer.json's "oracleAddon" and
 * "wowFolder" (relative to the project folder), else the environment's
 * WUD_ORACLE_ADDON and WOW_FOLDER, else the addon in this repo.
 */
export function oracleConfig(projectDir: string, env: NodeJS.ProcessEnv = process.env): OracleConfig {
  let data: Record<string, unknown> = {};
  const file = path.join(projectDir, "designer.json");
  if (fs.existsSync(file)) {
    try {
      const d = JSON.parse(fs.readFileSync(file, "utf8"));
      if (d && typeof d === "object") data = d;
    } catch {
      /* the store reports a broken designer.json */
    }
  }
  const pick = (key: string, envKey: string) =>
    typeof data[key] === "string" && data[key] ? path.resolve(projectDir, data[key] as string) : env[envKey] ? path.resolve(env[envKey]!) : undefined;
  return { addonDir: pick("oracleAddon", "WUD_ORACLE_ADDON") ?? DEFAULT_ADDON_DIR, wowFolder: pick("wowFolder", "WOW_FOLDER") };
}

// ---------------------------------------------------------------------------
// Lua data out

const LUA_KEYWORDS = new Set(["and", "break", "do", "else", "elseif", "end", "false", "for", "function", "if", "in", "local", "nil", "not", "or", "repeat", "return", "then", "true", "until", "while"]);

function luaString(s: string): string {
  let out = '"';
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (ch === "\\") out += "\\\\";
    else if (ch === '"') out += '\\"';
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (c < 32 || c === 127) out += "\\" + String(c).padStart(3, "0");
    else out += ch;
  }
  return out + '"';
}

/** A JS value as a Lua literal: data only (strings, numbers, booleans, tables). */
export function luaLiteral(v: unknown, indent = ""): string {
  if (typeof v === "string") return luaString(v);
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new Error("not a finite number");
    return String(v);
  }
  if (typeof v === "boolean") return String(v);
  if (Array.isArray(v)) {
    if (!v.length) return "{}";
    const inner = indent + "  ";
    return "{\n" + v.map((x) => inner + luaLiteral(x, inner) + ",\n").join("") + indent + "}";
  }
  if (v && typeof v === "object") {
    const entries = Object.entries(v).filter(([, x]) => x !== undefined && x !== null);
    if (!entries.length) return "{}";
    const inner = indent + "  ";
    const key = (k: string) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(k) && !LUA_KEYWORDS.has(k) ? k : `[${luaString(k)}]`);
    if (entries.length <= 8 && entries.every(([, x]) => typeof x !== "object")) {
      return "{ " + entries.map(([k, x]) => `${key(k)} = ${luaLiteral(x, inner)}`).join(", ") + " }";
    }
    return "{\n" + entries.map(([k, x]) => `${inner}${key(k)} = ${luaLiteral(x, inner)},\n`).join("") + indent + "}";
  }
  throw new Error(`can't write ${typeof v} as Lua data`);
}

// ---------------------------------------------------------------------------
// Lua data in: a small parser for saved variables (NAME = value, ...)

class LuaParser {
  i = 0;
  constructor(private s: string, private decode: boolean) {}

  fail(msg: string): never {
    const line = this.s.slice(0, this.i).split("\n").length;
    throw new Error(`Lua data, line ${line}: ${msg}`);
  }

  ws(): void {
    const s = this.s;
    for (;;) {
      while (this.i < s.length && /\s/.test(s[this.i])) this.i++;
      if (s.startsWith("--", this.i)) {
        const long = /^--\[(=*)\[/.exec(s.slice(this.i, this.i + 40));
        if (long) {
          const end = s.indexOf("]" + long[1] + "]", this.i);
          this.i = end < 0 ? s.length : end + long[1].length + 2;
        } else {
          const nl = s.indexOf("\n", this.i);
          this.i = nl < 0 ? s.length : nl + 1;
        }
        continue;
      }
      return;
    }
  }

  ident(): string | null {
    const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(this.s.slice(this.i, this.i + 200));
    if (!m) return null;
    this.i += m[0].length;
    return m[0];
  }

  expect(ch: string): void {
    this.ws();
    if (this.s[this.i] !== ch) this.fail(`expected "${ch}"`);
    this.i++;
  }

  /** NAME = value (and Dotted.Name = value) until the end. */
  assignments(): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (;;) {
      this.ws();
      if (this.i >= this.s.length) return out;
      if (this.s.startsWith("local ", this.i)) {
        // "local _, Oracle = ..." in Questions.lua: skip the line
        const nl = this.s.indexOf("\n", this.i);
        this.i = nl < 0 ? this.s.length : nl + 1;
        continue;
      }
      let n = this.ident();
      if (!n) this.fail("expected a name");
      while (this.s[this.i] === ".") {
        this.i++;
        const more = this.ident();
        if (!more) this.fail("expected a name after .");
        n += "." + more;
      }
      this.expect("=");
      out[n] = this.value();
      this.ws();
      if (this.s[this.i] === ";") this.i++;
    }
  }

  value(): unknown {
    this.ws();
    const c = this.s[this.i];
    if (c === "{") return this.table();
    if (c === '"' || c === "'") return this.string();
    if (c === "[" && /^\[=*\[/.test(this.s.slice(this.i, this.i + 40))) return this.longString();
    const num = /^-?(0[xX][0-9a-fA-F]+|(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?)/.exec(this.s.slice(this.i, this.i + 64));
    if (num) {
      this.i += num[0].length;
      return Number(num[0]);
    }
    const save = this.i;
    const id = this.ident();
    if (id === "true") return true;
    if (id === "false") return false;
    if (id === "nil") return null;
    if (id === "inf") return Infinity;
    if (id === "nan") return NaN;
    this.i = save;
    this.fail(`unexpected "${this.s.slice(this.i, this.i + 20)}"`);
  }

  text(raw: string): string {
    return this.decode ? Buffer.from(raw, "latin1").toString("utf8") : raw;
  }

  string(): string {
    const q = this.s[this.i++];
    let out = "";
    for (;;) {
      if (this.i >= this.s.length) this.fail("a string doesn't end");
      const ch = this.s[this.i++];
      if (ch === q) break;
      if (ch === "\n") this.fail("a line break in a string");
      if (ch !== "\\") { out += ch; continue; }
      const e = this.s[this.i++];
      const simple: Record<string, string> = { n: "\n", t: "\t", r: "\r", a: "\x07", b: "\b", f: "\f", v: "\v", "\\": "\\", '"': '"', "'": "'", "\n": "\n" };
      if (e in simple) out += simple[e];
      else if (e === "x") { out += String.fromCharCode(parseInt(this.s.slice(this.i, this.i + 2), 16)); this.i += 2; }
      else if (/\d/.test(e)) {
        const m = /^\d{1,3}/.exec(this.s.slice(this.i - 1, this.i + 2))!;
        this.i += m[0].length - 1;
        out += String.fromCharCode(Number(m[0]) & 255);
      } else out += e;
    }
    return this.text(out);
  }

  longString(): string {
    const m = /^\[(=*)\[/.exec(this.s.slice(this.i, this.i + 40))!;
    this.i += m[0].length;
    if (this.s[this.i] === "\n") this.i++;
    const end = this.s.indexOf("]" + m[1] + "]", this.i);
    if (end < 0) this.fail("a long string doesn't end");
    const raw = this.s.slice(this.i, end);
    this.i = end + m[1].length + 2;
    return this.text(raw);
  }

  table(): unknown {
    this.i++; // {
    const entries: [string | number, unknown][] = [];
    let next = 1;
    for (;;) {
      this.ws();
      const c = this.s[this.i];
      if (c === undefined) this.fail("a table doesn't end");
      if (c === "}") { this.i++; break; }
      if (c === "[" && !/^\[=*\[/.test(this.s.slice(this.i, this.i + 40))) {
        this.i++;
        const k = this.value();
        this.expect("]");
        this.expect("=");
        const v = this.value();
        if (typeof k === "string" || typeof k === "number") entries.push([k, v]);
        else if (typeof k === "boolean") entries.push([String(k), v]);
      } else {
        const save = this.i;
        const id = this.ident();
        this.ws();
        if (id && !["true", "false", "nil"].includes(id) && this.s[this.i] === "=" && this.s[this.i + 1] !== "=") {
          this.i++;
          entries.push([id, this.value()]);
        } else {
          this.i = save;
          entries.push([next++, this.value()]);
        }
      }
      this.ws();
      if (this.s[this.i] === "," || this.s[this.i] === ";") this.i++;
    }
    // 1..n with nothing else: a list; otherwise an object
    const live = entries.filter(([, v]) => v !== null);
    if (!live.length) return [];
    const nums = live.filter(([k]) => typeof k === "number").map(([k]) => k as number).sort((a, b) => a - b);
    if (nums.length === live.length && nums.every((k, i) => k === i + 1)) {
      const arr: unknown[] = [];
      for (const [k, v] of live) arr[(k as number) - 1] = v;
      return arr;
    }
    const obj: Record<string, unknown> = {};
    for (const [k, v] of live) obj[String(k)] = v;
    return obj;
  }
}

/** Parses Lua assignments of plain data (a saved-variables file, Questions.lua). */
export function parseLua(text: string, opts: { bytes?: boolean } = {}): Record<string, unknown> {
  return new LuaParser(text, !!opts.bytes).assignments();
}

/** A Lua file read byte for byte (escapes like \226\128\166 make UTF-8 again). */
export function parseLuaFile(file: string): Record<string, unknown> {
  return parseLua(fs.readFileSync(file, "latin1"), { bytes: true });
}

// ---------------------------------------------------------------------------
// writing questions and previews

function atomicWrite(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

function requireAddonDir(addonDir: string): void {
  if (!fs.existsSync(path.join(addonDir, "Oracle.toc"))) {
    throw new UserError(`The Oracle addon isn't at ${addonDir} (no Oracle.toc). Set "oracleAddon" in designer.json or WUD_ORACLE_ADDON.`);
  }
}

/** The questions waiting in Questions.lua (none when there's no file). */
export function readQuestions(addonDir: string): QuestionFile {
  const file = path.join(addonDir, "Questions.lua");
  if (!fs.existsSync(file)) return { stamp: 0, list: [] };
  const data = parseLuaFile(file)["Oracle.questions"] as { stamp?: number; list?: Question[] } | undefined;
  return { stamp: Number(data?.stamp) || 0, list: Array.isArray(data?.list) ? data!.list : [] };
}

/** Checks questions and gives each its id. */
export function checkQuestions(input: unknown[]): Question[] {
  return input.map((q, i) => {
    const r = questionSchema.safeParse(q);
    if (!r.success) throw new UserError(`Question ${i + 1}: ${r.error.issues.map((x) => `${x.path.join(".") || "question"}: ${x.message}`).join("; ")}`);
    return { ...r.data, id: r.data.id ?? defaultId(r.data) } as Question;
  });
}

export const MAX_QUESTIONS = 300;

/**
 * Writes questions into Questions.lua: merged with those waiting there (a
 * question with the same id is replaced), or instead of them (replace).
 * Every write gets a new stamp (seconds), so the addon answers again.
 */
export function writeQuestions(addonDir: string, questions: unknown[], opts: { replace?: boolean; now?: number } = {}): QuestionFile {
  requireAddonDir(addonDir);
  const add = checkQuestions(questions);
  const old = opts.replace ? { stamp: 0, list: [] } : readQuestions(addonDir);
  const byId = new Map<string, Question>();
  for (const q of old.list) if (q && typeof q.id === "string") byId.set(q.id, q);
  for (const q of add) {
    byId.delete(q.id); // a replaced question moves to the end
    byId.set(q.id, q);
  }
  const list = [...byId.values()];
  if (list.length > MAX_QUESTIONS) throw new UserError(`Too many questions (${list.length}, at most ${MAX_QUESTIONS}); ask with replace: true.`);
  const now = Math.floor((opts.now ?? Date.now()) / 1000);
  const stamp = Math.max(now, old.stamp + 1);
  const qf = { stamp, list };
  atomicWrite(
    path.join(addonDir, "Questions.lua"),
    "-- Written by WoW UI Designer: questions for Oracle, answered at the next /reload.\n" +
      "-- Plain data only. Don't edit: ask through the designer (oracle_ask).\n" +
      "local _, Oracle = ...\n" +
      `Oracle.questions = ${luaLiteral(qf)}\n`,
  );
  return qf;
}

/** The layouts in Previews.lua, by name, with their Lua. */
export function readPreviews(addonDir: string): Map<string, string> {
  const out = new Map<string, string>();
  const file = path.join(addonDir, "Previews.lua");
  if (!fs.existsSync(file)) return out;
  const text = fs.readFileSync(file, "utf8");
  const re = /^-- @preview ([A-Za-z_][A-Za-z0-9_]*)\nOracle\.previews\["\1"\] = function\(\.\.\.\)\n([\s\S]*?)\nend -- @end \1$/gm;
  for (const m of text.matchAll(re)) out.set(m[1], m[2]);
  return out;
}

/**
 * Puts a layout's generated Lua into Previews.lua (next to the others),
 * wrapped in a function the addon calls with (addon name, ns) when a layout
 * question names it, so it builds only when asked and in its own ns.
 */
export function writePreview(addonDir: string, layoutName: string, lua: string): void {
  requireAddonDir(addonDir);
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(layoutName)) throw new UserError(`Not a layout name: ${layoutName}`);
  const all = readPreviews(addonDir);
  all.set(layoutName, lua.replace(/\n+$/, ""));
  let text = "-- Written by WoW UI Designer: generated layouts for Oracle to build and measure.\n-- Don't edit: oracle_check_layout writes them.\nlocal _, Oracle = ...\nOracle.previews = {}\n";
  for (const [n, body] of all) text += `\n-- @preview ${n}\nOracle.previews["${n}"] = function(...)\n${body}\nend -- @end ${n}\n`;
  atomicWrite(path.join(addonDir, "Previews.lua"), text);
}

// ---------------------------------------------------------------------------
// reading answers

export interface Answer {
  id: string;
  type: string;
  error?: string;
  hash?: string;
  at?: number;
  [k: string]: unknown;
}

export interface Run {
  at: number;
  stamp?: number;
  state: string;
  finishedAt?: number;
  client?: Record<string, unknown>;
  answers: Record<string, Answer>;
}

export type AnswersRead =
  | { found: false; reason: string }
  | { found: true; savedAt: number; run: Run | null };

/** The game's data folders under the WoW folder: WTF/ itself, or _xxx_/WTF/ (one per game flavour). */
function wtfFolders(wowFolder: string): string[] {
  const out: string[] = [];
  if (fs.existsSync(path.join(wowFolder, "WTF"))) out.push(path.join(wowFolder, "WTF"));
  try {
    for (const d of fs.readdirSync(wowFolder)) {
      if (/^_.*_$/.test(d) && fs.existsSync(path.join(wowFolder, d, "WTF"))) out.push(path.join(wowFolder, d, "WTF"));
    }
  } catch {
    /* no such folder */
  }
  return out;
}

/** The newest SavedVariables/Oracle.lua of any account (only that file is looked at). */
export function findAnswersFile(wowFolder: string): { file: string; mtime: number } | null {
  let best: { file: string; mtime: number } | null = null;
  for (const wtf of wtfFolders(wowFolder)) {
    let accounts: string[] = [];
    try {
      accounts = fs.readdirSync(path.join(wtf, "Account"));
    } catch {
      continue;
    }
    for (const a of accounts) {
      const file = path.join(wtf, "Account", a, "SavedVariables", "Oracle.lua");
      try {
        const st = fs.statSync(file);
        if (st.isFile() && (!best || st.mtimeMs > best.mtime)) best = { file, mtime: st.mtimeMs };
      } catch {
        /* this account has no answers */
      }
    }
  }
  return best;
}

/** Reads the newest answers. Never reports the file's path (it holds the account's name). */
export function readAnswers(cfg: OracleConfig): AnswersRead {
  if (!cfg.wowFolder) return { found: false, reason: 'The game\'s folder isn\'t set: put "wowFolder" in designer.json or set WOW_FOLDER.' };
  const f = findAnswersFile(cfg.wowFolder);
  if (!f) return { found: false, reason: "No answers yet: the game writes Oracle.lua at the /reload after Oracle answered." };
  return readAnswersFile(f.file, f.mtime);
}

export function readAnswersFile(file: string, mtime = fs.statSync(file).mtimeMs): AnswersRead {
  const db = parseLuaFile(file).ORACLE_DB as { run?: Run } | undefined;
  const run = db && typeof db === "object" && db.run && typeof db.run === "object" ? db.run : null;
  if (run && Array.isArray(run.answers)) run.answers = {};
  return { found: true, savedAt: Math.floor(mtime / 1000), run };
}

// ---------------------------------------------------------------------------
// comparing with the designer

export interface LayoutOff {
  id: string;
  /** What's off: x, y (from the root's top left), w, h, or "missing" / "hidden". */
  what: string;
  game?: number;
  designer?: number;
  diff?: number;
}

export interface LayoutComparison {
  hash?: string;
  screen: { game?: { w: number; h: number }; designer: { w: number; h: number } };
  root: { game?: Rect; designer: Rect };
  off: LayoutOff[];
  compared: number;
  error?: string;
}

/** The hash a layout question carries: of the generated layout file. */
export function luaHash(lua: string): string {
  return createHash("sha1").update(lua).digest("hex").slice(0, 12);
}

/**
 * A layout's answer against computeRects: positions relative to the root's
 * top left (the screens differ), sizes as they are; a widget off by more
 * than `tolerance` units on any of them is listed, as are widgets the game
 * didn't make or doesn't show.
 */
export function compareLayout(layout: Layout, answer: Answer, tolerance = 1): LayoutComparison {
  const rects = computeRects(layout);
  const frames = (answer.frames && typeof answer.frames === "object" ? answer.frames : {}) as Record<string, { rect?: Rect; shown?: boolean; visible?: boolean }>;
  const rootId = layout.root;
  const dRoot = rects[rootId];
  const gRoot = frames[rootId]?.rect;
  const off: LayoutOff[] = [];
  let compared = 0;
  for (const id of Object.keys(layout.widgets)) {
    const d = rects[id];
    if (!d) continue;
    const g = frames[id];
    if (!g || !g.rect) {
      off.push({ id, what: g ? "unplaced" : "missing" });
      continue;
    }
    compared++;
    const rel = (r: Rect, root: Rect | undefined) => ({ x: r.x - (root?.x ?? 0), y: r.y - (root?.y ?? 0) });
    const dr = rel(d, dRoot);
    const gr = rel(g.rect, gRoot);
    const pairs: [string, number, number][] = [
      ["x", gr.x, dr.x],
      ["y", gr.y, dr.y],
      ["w", g.rect.w, d.w],
      ["h", g.rect.h, d.h],
    ];
    if (id === rootId) pairs.splice(0, 2); // the root's place is the screen's business
    for (const [what, gv, dv] of pairs) {
      const diff = Math.round((gv - dv) * 1000) / 1000;
      if (Math.abs(diff) > tolerance) off.push({ id, what, game: Math.round(gv * 1000) / 1000, designer: Math.round(dv * 1000) / 1000, diff });
    }
  }
  const s = layout.screen && layout.screen.w > 0 ? layout.screen : { w: 1366, h: 768 };
  return {
    hash: answer.hash,
    screen: { game: answer.screen as { w: number; h: number } | undefined, designer: { w: s.w, h: s.h } },
    root: { game: gRoot, designer: dRoot },
    off,
    compared,
    ...(answer.error ? { error: String(answer.error) } : {}),
  };
}

export function comparisonText(name: string, c: LayoutComparison): string {
  const lines = [`Layout "${name}" in the game against the designer (${c.compared} frames measured; places from the root's top left, tolerance 1):`];
  if (c.error) lines.push(`The addon reported an error while measuring: ${c.error}`);
  if (c.screen.game) lines.push(`Screen: game ${c.screen.game.w}x${c.screen.game.h}, designer ${c.screen.designer.w}x${c.screen.designer.h}.`);
  if (!c.off.length) lines.push("Everything is where the designer puts it.");
  for (const o of c.off) {
    lines.push(o.game === undefined ? `- ${o.id}: ${o.what} in the game` : `- ${o.id}.${o.what}: game ${o.game}, designer ${o.designer} (${(o.diff ?? 0) > 0 ? "+" : ""}${o.diff})`);
  }
  return lines.join("\n");
}

export interface FontCalibration {
  font: string;
  known: boolean;
  game: { size?: number; file?: string; flags?: string; color?: unknown };
  designer?: { size: number; color: string };
  /** Per text: the game's width, the designer's, game / designer. */
  texts: { text: string; game: number; designer: number; ratio: number }[];
  /** The game's total width over the designer's, over all texts. */
  ratio?: number;
}

/** A font answer against the designer's font: widths and their ratio. */
export function fontCalibration(answer: Answer): FontCalibration {
  const fontName = String(answer.id).replace(/^font:/, "");
  const info = (answer.info ?? {}) as { size?: number; file?: string; flags?: string; color?: unknown };
  const known = Object.prototype.hasOwnProperty.call(FONTS, fontName);
  const style = known ? FONTS[fontName] : undefined;
  const size = style?.size ?? info.size ?? 12;
  const texts: FontCalibration["texts"] = [];
  let g = 0, d = 0;
  for (const t of (Array.isArray(answer.texts) ? answer.texts : []) as { text: string; w: number }[]) {
    if (typeof t?.text !== "string" || typeof t.w !== "number") continue;
    const dw = measureText(t.text, size);
    texts.push({ text: t.text, game: t.w, designer: Math.round(dw * 1000) / 1000, ratio: dw > 0 ? Math.round((t.w / dw) * 1000) / 1000 : 0 });
    g += t.w;
    d += dw;
  }
  return { font: fontName, known, game: info, designer: style ? { size: style.size, color: style.color } : undefined, texts, ...(d > 0 ? { ratio: Math.round((g / d) * 1000) / 1000 } : {}) };
}

// ---------------------------------------------------------------------------
// question sets and status

/** The ready-made question sets (addon/questions/<name>.json), by name. */
export function questionSets(dir = QUESTION_SETS_DIR): Record<string, { description: string; questions: unknown[] }> {
  const out: Record<string, { description: string; questions: unknown[] }> = {};
  if (!fs.existsSync(dir)) return out;
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith(".json")) continue;
    const data = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
    out[f.replace(/\.json$/, "")] = { description: String(data.description ?? ""), questions: Array.isArray(data.questions) ? data.questions : [] };
  }
  return out;
}

export interface OracleStatus {
  addon: { folder: string; present: boolean };
  wowFolderSet: boolean;
  questions: { stamp: number; count: number; ids: string[] };
  previews: string[];
  answers:
    | { found: false; reason: string }
    | { found: true; savedAt: number; runAt?: number; state?: string; stamp?: number; current: boolean; count: number; errors: number };
  sets: string[];
}

/** What GET /api/oracle shows: the questions waiting and the last answers (no paths into the game's folder). */
export function oracleStatus(projectDir: string): OracleStatus {
  const cfg = oracleConfig(projectDir);
  const present = fs.existsSync(path.join(cfg.addonDir, "Oracle.toc"));
  const qs = present ? readQuestions(cfg.addonDir) : { stamp: 0, list: [] };
  const a = readAnswers(cfg);
  let answers: OracleStatus["answers"];
  if (!a.found) answers = a;
  else {
    const list = Object.values(a.run?.answers ?? {});
    answers = {
      found: true,
      savedAt: a.savedAt,
      runAt: a.run?.at,
      state: a.run?.state,
      stamp: a.run?.stamp,
      current: !!a.run && qs.stamp > 0 && a.run.stamp === qs.stamp,
      count: list.length,
      errors: list.filter((x) => x && x.error).length,
    };
  }
  return {
    addon: { folder: cfg.addonDir, present },
    wowFolderSet: !!cfg.wowFolder,
    questions: { stamp: qs.stamp, count: qs.list.length, ids: qs.list.map((q) => q.id) },
    previews: present ? [...readPreviews(cfg.addonDir).keys()] : [],
    answers,
    sets: Object.keys(questionSets()),
  };
}

// ---------------------------------------------------------------------------
// MCP tools

function text(t: string): CallToolResult {
  return { content: [{ type: "text", text: t }] };
}

async function guard(fn: () => CallToolResult | Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await fn();
  } catch (e) {
    return { content: [{ type: "text", text: `Error: ${e instanceof Error ? e.message : String(e)}` }], isError: true };
  }
}

const RELOAD =
  "In the game: type /reload; Oracle answers after loading (in chat: \"answered N questions\"). Then /reload once more (or Save in /oracle): " +
  "that's when the game writes the answers. Then call oracle_answers.";

function when(sec: number | undefined): string {
  return sec ? new Date(sec * 1000).toISOString().replace(".000Z", "Z") : "?";
}

const MAX_TEXT = 60000;

/** The Oracle tools: oracle_ask, oracle_answers, oracle_check_layout. */
export function registerOracleTools(server: McpServer, store: ProjectStore): void {
  const cfg = () => oracleConfig(store.dir);

  server.registerTool(
    "oracle_ask",
    {
      title: "Ask the game",
      description:
        "Asks the game (through the Oracle addon, a development tool) what only it knows: a frame's size, anchors, regions and children; a template's; a font's file, size, colour and the widths of texts in it; " +
        "whether globals exist; atlas sizes; whether texture files exist; which methods a frame type (a PlayerModel, ...) has. Give questions, or a ready-made set (gameFrames, fonts, templates, globals, itemSlots). Questions merge with those waiting (same id: replaced). " +
        "Nothing runs as code: only these question types. Then the user reloads the game twice and you read with oracle_answers.",
      inputSchema: {
        questions: z.array(questionSchema).max(MAX_QUESTIONS).optional().describe("The questions."),
        set: z.string().optional().describe("A ready-made set from addon/questions: gameFrames, fonts, templates, globals, itemSlots."),
        replace: z.boolean().optional().describe("Drop the questions waiting first (default: merge)."),
      },
    },
    ({ questions, set, replace }) =>
      guard(() => {
        const list: unknown[] = [...(questions ?? [])];
        if (set) {
          const sets = questionSets();
          if (!sets[set]) throw new UserError(`No question set "${set}". There are: ${Object.keys(sets).join(", ") || "none"}.`);
          list.push(...sets[set].questions);
        }
        if (!list.length) throw new UserError("Nothing to ask: give questions or a set.");
        const c = cfg();
        const ids = checkQuestions(list).map((q) => q.id);
        const qf = writeQuestions(c.addonDir, list, { replace });
        return text(`Asked ${ids.length} question(s): ${ids.join(", ")}.\n${qf.list.length} question(s) wait in Questions.lua (stamp ${qf.stamp}).\n\n${RELOAD}`);
      }),
  );

  server.registerTool(
    "oracle_answers",
    {
      title: "The game's answers",
      description:
        "Reads Oracle's last answers from the game's saved variables (only Oracle's own file). Says whether they answer the questions now waiting, then each answer as JSON; " +
        "font answers come with the designer's widths beside the game's (ratio game/designer), layout answers with the comparison against the designer.",
      inputSchema: {
        since: z.number().optional().describe("Only answers given at or after this time (Unix seconds)."),
        ids: z.array(z.string()).optional().describe("Only these question ids (or id prefixes ending in ':' such as \"font:\")."),
      },
      annotations: { readOnlyHint: true },
    },
    ({ since, ids }) =>
      guard(() => {
        const c = cfg();
        const a = readAnswers(c);
        if (!a.found) return text(a.reason);
        const run = a.run;
        if (!run) return text("Oracle.lua holds no run yet.");
        const qs = readQuestions(c.addonDir);
        const lines: string[] = [];
        lines.push(
          `Answers from a run at ${when(run.at)} (${run.state}), saved ${when(a.savedAt)}; ` +
            (run.stamp === qs.stamp ? "they answer the questions waiting now." : `they answer an older set of questions (theirs ${run.stamp ?? "?"}, waiting ${qs.stamp || "none"}): ${RELOAD}`),
        );
        if (run.client) lines.push(`Client: ${JSON.stringify(run.client)}`);
        const pick = (id: string) => !ids?.length || ids.some((p) => (p.endsWith(":") ? id.startsWith(p) : id === p));
        const answers = Object.values(run.answers ?? {}).filter((x) => x && pick(String(x.id)) && (since === undefined || (x.at ?? run.at) >= since));
        for (const ans of answers) {
          let extra = "";
          if (ans.type === "font" && !ans.error) {
            const cal = fontCalibration(ans);
            if (cal.ratio !== undefined) extra = `\n  calibration: game/designer width ${cal.ratio}${cal.known ? "" : " (a font the designer doesn't know)"}`;
          }
          if (ans.type === "layout" && !ans.error) {
            const layoutName = String(ans.id).replace(/^layout:/, "");
            try {
              extra = "\n" + comparisonText(layoutName, compareLayout(store.get(layoutName).layout, ans));
            } catch {
              /* the layout is gone: the raw answer stays */
            }
          }
          lines.push(`\n## ${ans.id} (${ans.type})${ans.error ? ` ERROR: ${ans.error}` : ""}${extra}\n${JSON.stringify(ans)}`);
        }
        if (!answers.length) lines.push("No answers match.");
        let out = lines.join("\n");
        if (out.length > MAX_TEXT) out = out.slice(0, MAX_TEXT) + `\n\n... cut at ${MAX_TEXT} characters: ask for fewer with ids.`;
        return text(out);
      }),
  );

  server.registerTool(
    "oracle_check_layout",
    {
      title: "Check a layout in the game",
      description:
        "Checks a layout in the game: the first call writes its generated Lua for Oracle and asks it to build and measure the layout (the user reloads twice); " +
        "a later call, once the answer for this very version of the layout is in, lists the widgets whose place or size in the game is off from the designer's by more than 1 unit. " +
        "A layout on a game window opens that window first (open: false to leave it).",
      inputSchema: {
        name: z.string().describe("The layout's name."),
        open: z.boolean().optional().describe("For a layout on a game window: open it to measure (default true)."),
        delay: z.number().min(0).max(10).optional().describe("Seconds to wait before measuring (default 0.5)."),
        keep: z.boolean().optional().describe("Leave it shown after measuring (default: hidden again)."),
        screenshot: z.boolean().optional().describe("Take a screenshot while it's shown (in the game's Screenshots folder)."),
        ask: z.boolean().optional().describe("Ask again even when an answer for this version is in."),
      },
    },
    ({ name: layoutName, open, delay, keep, screenshot, ask }) =>
      guard(() => {
        const layout = store.get(layoutName).layout;
        const errors = validate(layout).filter((i) => i.level === "error");
        if (errors.length) throw new UserError(`"${layoutName}" has errors; fix them first:\n${errors.map((e) => `- ${e.message}`).join("\n")}`);
        const lua = generateLua(layout).layoutFile.text;
        const hash = luaHash(lua);
        const c = cfg();
        const id = `layout:${layout.name}`;
        if (!ask) {
          const a = readAnswers(c);
          const ans = a.found ? a.run?.answers?.[id] : undefined;
          if (ans && ans.hash === hash) {
            if (ans.error) return text(`The game couldn't build "${layoutName}": ${ans.error}\nFix it and call again with ask: true.`);
            const cmp = compareLayout(layout, ans);
            let out = comparisonText(layoutName, cmp);
            const shot = ans.screenshot as { taken?: boolean; localTime?: string } | undefined;
            if (shot?.taken) out += `\nScreenshot taken at ${shot.localTime} (game's local time), in the game's Screenshots folder.`;
            return text(out);
          }
        }
        const root = layout.widgets[layout.root];
        const rootIsGame = root?.type === "GameFrame";
        const frame = rootIsGame ? String(root.props?.frame ?? "") : "";
        const spec = frame ? GAME_FRAMES[frame] : undefined;
        const addon = rootIsGame ? String(root.props?.addon || spec?.addon || "") : "";
        writePreview(c.addonDir, layout.name, lua);
        writeQuestions(c.addonDir, [
          {
            type: "layout", id, layout: layout.name, root: layout.root, hash,
            ...(rootIsGame ? { rootIsGame: true } : {}),
            ...(rootIsGame && open !== false && /^[A-Za-z_]\w*$/.test(frame) ? { open: frame, ...(addon ? { openAddon: addon } : {}) } : {}),
            ...(delay !== undefined ? { delay } : {}),
            ...(keep ? { keep } : {}),
            ...(screenshot ? { screenshot } : {}),
          },
        ]);
        return text(`Wrote "${layoutName}" (version ${hash}) for Oracle and asked it to build and measure it.\n\n${RELOAD.replace("Then call oracle_answers.", "Then call oracle_check_layout again.")}`);
      }),
  );
}
