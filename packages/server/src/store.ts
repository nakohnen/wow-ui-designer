// The project folder on disk: `<name>.layout.json` files, `designer.json`,
// and the generated Lua in the configured output folder.
//
// The files are the truth. Several processes may work on the same folder at
// once (a `serve` for the editor and an `mcp` started by an LLM client), so
// every read and every change starts from what's on disk. What this process
// last wrote or read is kept to tell its own writes from someone else's.

import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import {
  CATALOG,
  applyOps as coreApplyOps,
  generateLua,
  newLayout,
  validate,
  type Issue,
  type Layout,
  type Op,
  type Widget,
} from "./core.js";
import { UserError, checkLayoutName, isLuaIdentifier } from "./names.js";

/** Who made a change: the editor (HTTP API), an LLM (MCP), or someone else writing the file. */
export type ChangeSource = "editor" | "mcp" | "file";

export interface ChangeEvent {
  name: string;
  /** null when the layout was deleted. */
  layout: Layout | null;
  by: ChangeSource;
  /** The editor tab that made the change (its own random id), echoed so it can recognise its own changes. MCP changes have none. */
  client?: string;
}

export interface ProjectConfig {
  /** Where generated Lua goes, relative to the project folder. Default: the project folder. */
  output?: string;
}

export interface LayoutSummary {
  name: string;
  addon?: string;
  widgets?: number;
  /** Set when the file can't be loaded. */
  error?: string;
}

export interface LayoutState {
  layout: Layout;
  issues: Issue[];
  canUndo: boolean;
  canRedo: boolean;
}

export interface GeneratedFile {
  kind: "layout" | "handlers";
  /** Absolute path of the file. */
  path: string;
  /** The path relative to the project folder, for messages. */
  relPath: string;
  text: string;
  /** "written", "unchanged", "kept" (handlers we refused to change) or "not written" (write was false). */
  status: "written" | "unchanged" | "kept" | "not written";
  note?: string;
}

export interface GenerateResult {
  files: GeneratedFile[];
  tocLines: string[];
  issues: Issue[];
  outputDir: string;
}

const SUFFIX = ".layout.json";
const HISTORY_LIMIT = 200;

export class ProjectStore extends EventEmitter {
  readonly dir: string;
  /** The text of each layout file as this process last wrote or read it. */
  private known = new Map<string, string>();
  /** Undo and redo per layout: whole earlier layouts (they're small). */
  private history = new Map<string, { undo: Layout[]; redo: Layout[] }>();
  private watcher?: fs.FSWatcher;
  private timers = new Map<string, NodeJS.Timeout>();

  constructor(dir: string) {
    super();
    this.dir = path.resolve(dir);
    fs.mkdirSync(this.dir, { recursive: true });
    if (!fs.statSync(this.dir).isDirectory()) {
      throw new Error(`The project path is not a folder: ${this.dir}`);
    }
  }

  // ---- reading -----------------------------------------------------------

  /** All layouts in the folder, with a short summary each. */
  list(): LayoutSummary[] {
    const out: LayoutSummary[] = [];
    for (const file of fs.readdirSync(this.dir).sort()) {
      if (!file.endsWith(SUFFIX)) continue;
      const name = file.slice(0, -SUFFIX.length);
      if (!isLuaIdentifier(name)) continue;
      try {
        const layout = this.read(name, true);
        if (!layout) continue;
        out.push({ name, addon: layout.addon, widgets: Object.keys(layout.widgets).length });
      } catch (e) {
        out.push({ name, error: (e as Error).message });
      }
    }
    return out;
  }

  /** A layout with its issues; throws a 404 UserError when it doesn't exist. */
  get(name: string): LayoutState {
    return this.state(name, this.require(name));
  }

  exists(name: string): boolean {
    return fs.existsSync(this.file(checkLayoutName(name)));
  }

  // ---- changing ----------------------------------------------------------

  /** A new layout: a root Window of the given size, centred on the screen; or a root GameFrame standing in for a game window. */
  create(
    name: string,
    opts: { addon?: string; w?: number; h?: number; screen?: { w: number; h: number }; gameFrame?: string } = {},
    by: ChangeSource = "editor",
    client?: string,
  ): LayoutState {
    checkLayoutName(name);
    if (this.exists(name)) {
      throw new UserError(`A layout named "${name}" already exists. Pick another name, or change it with the other tools.`, 409);
    }
    if (opts.gameFrame !== undefined && !isLuaIdentifier(opts.gameFrame)) {
      throw new UserError(`gameFrame must be a game frame's global name, like AuctionHouseFrame (got "${opts.gameFrame}").`);
    }
    let layout = newLayout(name, {
      ...(opts.screen ? { screen: opts.screen } : {}),
      ...(opts.gameFrame ? { gameFrame: opts.gameFrame } : {}),
    });
    const ops: Op[] = [];
    if (opts.addon) ops.push({ op: "setLayout", set: { addon: opts.addon } });
    if (opts.w !== undefined || opts.h !== undefined) {
      const root = layout.widgets[layout.root];
      ops.push({
        op: "update",
        id: layout.root,
        set: { size: { ...root.size, ...(opts.w !== undefined ? { w: opts.w } : {}), ...(opts.h !== undefined ? { h: opts.h } : {}) } },
      });
    }
    if (ops.length) layout = runOps(layout, ops);
    this.write(name, layout);
    this.history.set(name, { undo: [], redo: [] });
    this.emitChange({ name, layout, by, client });
    return this.state(name, layout);
  }

  /** Replaces a layout as a whole (or creates it). */
  put(name: string, input: unknown, by: ChangeSource = "editor", client?: string): LayoutState {
    checkLayoutName(name);
    const layout = checkShape(input, name);
    const before = this.read(name, true);
    if (before) this.remember(name, before);
    this.write(name, layout);
    this.emitChange({ name, layout, by, client });
    return this.state(name, layout);
  }

  delete(name: string, by: ChangeSource = "editor", client?: string): void {
    this.require(name);
    fs.unlinkSync(this.file(name));
    this.known.delete(name);
    this.history.delete(name);
    this.emitChange({ name, layout: null, by, client });
  }

  /**
   * Applies operations, all or none. A `setLayout` that changes the name
   * moves the layout to its new file.
   */
  applyOps(name: string, ops: Op[], by: ChangeSource = "editor", client?: string): LayoutState {
    const before = this.require(name);
    if (!Array.isArray(ops) || ops.length === 0) {
      throw new UserError("No operations given: send a non-empty list of ops.");
    }
    const after = runOps(before, ops);
    checkShape(after, after.name); // the core keeps it sound; this guards the files
    if (after.name !== name) return this.moveTo(name, after, by, client);
    this.remember(name, before);
    this.write(name, after);
    this.emitChange({ name, layout: after, by, client });
    return this.state(name, after);
  }

  undo(name: string, by: ChangeSource = "editor", client?: string): LayoutState {
    return this.step(name, "undo", by, client);
  }

  redo(name: string, by: ChangeSource = "editor", client?: string): LayoutState {
    return this.step(name, "redo", by, client);
  }

  // ---- project config and Lua --------------------------------------------

  config(): ProjectConfig {
    const file = path.join(this.dir, "designer.json");
    if (!fs.existsSync(file)) return {};
    let data: unknown;
    try {
      data = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (e) {
      throw new UserError(`designer.json is not valid JSON: ${(e as Error).message}`);
    }
    if (!data || typeof data !== "object") throw new UserError("designer.json must hold an object, e.g. { \"output\": \"../MyAddon/UI\" }.");
    const output = (data as ProjectConfig).output;
    if (output !== undefined && (typeof output !== "string" || output.includes("\0"))) {
      throw new UserError("designer.json: \"output\" must be a folder path (a string).");
    }
    return { output };
  }

  setConfig(config: ProjectConfig): ProjectConfig {
    const current = fs.existsSync(path.join(this.dir, "designer.json"))
      ? JSON.parse(fs.readFileSync(path.join(this.dir, "designer.json"), "utf8"))
      : {};
    const next = { ...current, ...config };
    if (next.output !== undefined && typeof next.output !== "string") throw new UserError("\"output\" must be a string.");
    atomicWrite(path.join(this.dir, "designer.json"), JSON.stringify(next, null, 2) + "\n");
    return this.config();
  }

  /** The folder generated Lua goes into: designer.json's `output`, else the project folder. */
  outputDir(): string {
    const { output } = this.config();
    return output ? path.resolve(this.dir, output) : this.dir;
  }

  /**
   * Makes the Lua for a layout. With `write`, writes `<name>.lua` (always)
   * and the handlers file (created when missing; otherwise only new stubs
   * are appended, and existing code is never changed).
   */
  generate(name: string, opts: { write?: boolean } = {}): GenerateResult {
    const layout = this.require(name);
    const issues = validate(layout);
    const errors = issues.filter((i) => i.level === "error");
    if (errors.length) {
      throw new UserError(
        `The layout "${name}" has ${errors.length} error(s); fix them before generating Lua:\n` + formatIssues(errors),
        422,
        issues,
      );
    }
    const outDir = this.outputDir();
    const layoutBase = safeLuaFileName(undefined, `${name}.lua`);
    const handlersName = `${layout.handlers ?? `${name}Handlers`}`;
    // The handlers file name comes from the core; check it before reading it.
    const probe = generateLua(layout);
    const handlersBase = safeLuaFileName(probe.handlersFile.path, `${handlersName}.lua`);
    const layoutFileBase = safeLuaFileName(probe.layoutFile.path, layoutBase);
    const handlersPath = path.join(outDir, handlersBase);
    const existing = fs.existsSync(handlersPath) ? fs.readFileSync(handlersPath, "utf8") : undefined;
    const gen = existing === undefined ? probe : generateLua(layout, { existingHandlers: existing });

    const layoutPath = path.join(outDir, layoutFileBase);
    const files: GeneratedFile[] = [
      { kind: "layout", path: layoutPath, relPath: this.rel(layoutPath), text: gen.layoutFile.text, status: "not written" },
      { kind: "handlers", path: handlersPath, relPath: this.rel(handlersPath), text: gen.handlersFile.text, status: "not written" },
    ];

    if (opts.write) {
      fs.mkdirSync(outDir, { recursive: true });
      const [lf, hf] = files;
      const oldLayoutText = fs.existsSync(layoutPath) ? fs.readFileSync(layoutPath, "utf8") : undefined;
      if (oldLayoutText === lf.text) lf.status = "unchanged";
      else {
        atomicWrite(layoutPath, lf.text);
        lf.status = "written";
      }
      if (existing === undefined) {
        atomicWrite(handlersPath, hf.text);
        hf.status = "written";
      } else if (hf.text === existing) {
        hf.status = "unchanged";
      } else if (hf.text.startsWith(existing.replace(/\s+$/, ""))) {
        // Only new stubs appended after the code that's there.
        atomicWrite(handlersPath, hf.text);
        hf.status = "written";
        hf.note = "new handler stubs appended; existing code untouched";
      } else {
        hf.status = "kept";
        hf.text = existing;
        hf.note = "the file was left as it is: the generator would have changed existing code";
      }
    }
    return { files, tocLines: gen.tocLines, issues, outputDir: outDir };
  }

  // ---- watching ----------------------------------------------------------

  /**
   * Follows changes other processes make to the layout files (an `mcp`
   * started by an LLM client, a text editor) and emits them as changes by
   * "file". Our own writes are recognised by their text and not repeated.
   */
  watch(debounceMs = 60): void {
    if (this.watcher) return;
    // Know the current files first, so only later changes count.
    this.list();
    this.watcher = fs.watch(this.dir, (_event, file) => {
      if (!file) return;
      const f = file.toString();
      if (!f.endsWith(SUFFIX)) return;
      const name = f.slice(0, -SUFFIX.length);
      if (!isLuaIdentifier(name)) return;
      clearTimeout(this.timers.get(name));
      this.timers.set(
        name,
        setTimeout(() => {
          this.timers.delete(name);
          try {
            this.read(name, true);
          } catch (e) {
            this.emit("warning", `${name}${SUFFIX}: ${(e as Error).message}`);
          }
        }, debounceMs),
      );
    });
    this.watcher.on("error", (e) => this.emit("warning", `watching the project folder: ${e.message}`));
  }

  close(): void {
    this.watcher?.close();
    this.watcher = undefined;
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
  }

  // ---- internals ---------------------------------------------------------

  private file(name: string): string {
    return path.join(this.dir, name + SUFFIX);
  }

  private rel(p: string): string {
    return path.relative(this.dir, p) || ".";
  }

  private emitChange(ev: ChangeEvent): void {
    this.emit("change", ev);
  }

  private require(name: string): Layout {
    checkLayoutName(name);
    const layout = this.read(name, true);
    if (!layout) {
      const names = this.list().map((s) => s.name);
      throw new UserError(
        `There is no layout named "${name}".` +
          (names.length ? ` The layouts are: ${names.join(", ")}.` : " The project has no layouts yet; create one first."),
        404,
      );
    }
    return layout;
  }

  /**
   * Reads a layout from disk. When the text differs from what this process
   * knew, someone else changed it: the undo history no longer fits, and
   * (with `notify`) a change by "file" is emitted.
   */
  private read(name: string, notify: boolean): Layout | null {
    const file = this.file(name);
    let text: string;
    try {
      text = fs.readFileSync(file, "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      if (this.known.has(name)) {
        this.known.delete(name);
        this.history.delete(name);
        if (notify) this.emitChange({ name, layout: null, by: "file" });
      }
      return null;
    }
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch (e) {
      throw new UserError(`${name}${SUFFIX} is not valid JSON: ${(e as Error).message}`, 422);
    }
    const layout = checkShape(data, name);
    const prev = this.known.get(name);
    if (prev !== text) {
      this.known.set(name, text);
      // A file we didn't know yet is news only while watching (the watcher
      // learnt every file there was when it started).
      if (prev !== undefined || this.watcher) {
        this.history.delete(name);
        if (notify) this.emitChange({ name, layout, by: "file" });
      }
    }
    return layout;
  }

  private write(name: string, layout: Layout): void {
    const text = JSON.stringify(layout, null, 2) + "\n";
    // Known before the rename, so the watcher sees our own text and stays quiet.
    this.known.set(name, text);
    atomicWrite(this.file(name), text);
  }

  private remember(name: string, before: Layout): void {
    const h = this.history.get(name) ?? { undo: [], redo: [] };
    h.undo.push(before);
    if (h.undo.length > HISTORY_LIMIT) h.undo.shift();
    h.redo = [];
    this.history.set(name, h);
  }

  private step(name: string, dir: "undo" | "redo", by: ChangeSource, client?: string): LayoutState {
    const current = this.require(name);
    const h = this.history.get(name);
    const from = dir === "undo" ? h?.undo : h?.redo;
    if (!h || !from || from.length === 0) {
      throw new UserError(`Nothing to ${dir} for "${name}" (the history lives in this server's memory and starts when it starts).`, 409);
    }
    const target = from.pop()!;
    (dir === "undo" ? h.redo : h.undo).push(current);
    this.write(name, target);
    this.emitChange({ name, layout: target, by, client });
    return this.state(name, target);
  }

  private moveTo(oldName: string, layout: Layout, by: ChangeSource, client?: string): LayoutState {
    const name = checkLayoutName(layout.name);
    if (this.exists(name)) throw new UserError(`Can't rename "${oldName}" to "${name}": a layout with that name exists.`, 409);
    this.write(name, layout);
    fs.unlinkSync(this.file(oldName));
    this.known.delete(oldName);
    this.history.delete(oldName);
    this.history.set(name, { undo: [], redo: [] });
    this.emitChange({ name: oldName, layout: null, by, client });
    this.emitChange({ name, layout, by, client });
    return this.state(name, layout);
  }

  private state(name: string, layout: Layout): LayoutState {
    const h = this.history.get(name);
    return { layout, issues: validate(layout), canUndo: !!h?.undo.length, canRedo: !!h?.redo.length };
  }
}

// ---- helpers ---------------------------------------------------------------

/** Writes a file through a temporary file and a rename, so readers never see half of it. */
export function atomicWrite(file: string, text: string): void {
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`);
  try {
    fs.writeFileSync(tmp, text, "utf8");
    fs.renameSync(tmp, file);
  } catch (e) {
    try {
      fs.unlinkSync(tmp);
    } catch {
      /* already gone */
    }
    throw e;
  }
}

function runOps(layout: Layout, ops: Op[]): Layout {
  try {
    return coreApplyOps(layout, ops).layout;
  } catch (e) {
    throw new UserError(`The operations were not applied (none of them): ${(e as Error).message}`);
  }
}

/** A file name from the core, reduced to a bare `<identifier>.lua`; else the fallback. */
function safeLuaFileName(fromCore: string | undefined, fallback: string): string {
  const base = fromCore ? path.basename(fromCore) : fallback;
  const m = /^([A-Za-z_][A-Za-z0-9_]*)\.lua$/.exec(base);
  return m && isLuaIdentifier(m[1]) ? base : fallback;
}

export function formatIssues(issues: Issue[]): string {
  return issues.map((i) => `- ${i.level}${i.widget ? ` [${i.widget}]` : ""}: ${i.message}`).join("\n");
}

/**
 * Checks that loaded or received JSON has the shape of a layout (the core's
 * `validate` then finds the subtler problems). Missing lists and tables on a
 * widget are filled in, so hand-written files stay short. Throws a UserError
 * listing every problem.
 */
export function checkShape(data: unknown, name: string): Layout {
  const problems: string[] = [];
  const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
  if (!isObj(data)) throw new UserError(`A layout must be a JSON object.`, 422);
  const layout = structuredClone(data) as unknown as Layout;
  if (layout.version !== 1) problems.push(`"version" must be 1`);
  if (layout.name !== name) layout.name = name; // the file name decides
  if (layout.addon !== undefined && typeof layout.addon !== "string") problems.push(`"addon" must be a string`);
  if (layout.handlers !== undefined && !isLuaIdentifier(layout.handlers)) problems.push(`"handlers" must be a Lua identifier`);
  if (layout.screen !== undefined && !(isObj(layout.screen) && typeof layout.screen.w === "number" && typeof layout.screen.h === "number")) {
    problems.push(`"screen" must be { "w": number, "h": number }`);
  }
  if (!isObj(layout.widgets)) {
    problems.push(`"widgets" must be an object of widgets by id`);
  } else {
    if (typeof layout.root !== "string" || !layout.widgets[layout.root]) problems.push(`"root" must name a widget in "widgets"`);
    for (const [id, w0] of Object.entries(layout.widgets)) {
      if (!isObj(w0)) {
        problems.push(`widget "${id}" must be an object`);
        continue;
      }
      const w = w0 as unknown as Widget;
      if (w.id === undefined) w.id = id;
      if (w.id !== id) problems.push(`widget "${id}" has id "${w.id}"; they must match`);
      if (!isLuaIdentifier(id)) problems.push(`widget id "${id}" is not a Lua identifier`);
      if (!(w.type in CATALOG)) problems.push(`widget "${id}" has an unknown type "${String(w.type)}" (types: ${Object.keys(CATALOG).join(", ")})`);
      w.children ??= [];
      w.anchors ??= [];
      w.props ??= {};
      w.scripts ??= {};
      if (!Array.isArray(w.children) || w.children.some((c) => typeof c !== "string" || !layout.widgets[c])) {
        problems.push(`widget "${id}": "children" must list ids of widgets in the layout`);
      }
      if (!Array.isArray(w.anchors) || w.anchors.some((a) => !isObj(a) || typeof a.point !== "string")) {
        problems.push(`widget "${id}": "anchors" must be a list of { point, relativeTo?, relativePoint?, x?, y? }`);
      }
      if (!isObj(w.props)) problems.push(`widget "${id}": "props" must be an object`);
      if (!isObj(w.scripts)) problems.push(`widget "${id}": "scripts" must be an object`);
      if (id !== layout.root && (typeof w.parent !== "string" || !layout.widgets[w.parent])) {
        problems.push(`widget "${id}" needs a "parent" that is in the layout`);
      }
      if (w.globalName !== undefined && !isLuaIdentifier(w.globalName)) problems.push(`widget "${id}": "globalName" must be a Lua identifier`);
    }
  }
  if (problems.length) {
    throw new UserError(`This is not a valid layout:\n- ${problems.join("\n- ")}`, 422);
  }
  return layout;
}
