// The editor's state: which layout is open, the selection, undo and redo,
// and the save state. Every change is an operation: it's applied here at
// once (so the canvas never waits) and sent to the server, which writes it
// and tells every open editor through the WebSocket.
import { useSyncExternalStore } from "react";
import { applyOps, newLayout, type Layout, type Op } from "@wow-ui-designer/core";
import type { Api, LayoutMessage } from "./api";
import { changedIds, stableStringify } from "./editOps";

export type SaveState = { state: "saved" | "saving" | "error"; message?: string };

export interface EditorState {
  names: string[];
  name: string | null;
  layout: Layout | null;
  selection: string | null;
  undo: Op[][];
  redo: Op[][];
  save: SaveState;
  /** Widgets changed by someone else just now, to flash on the canvas. */
  flash: { ids: string[]; key: number };
  live: boolean;
  /** A message for the user that isn't a save error (e.g. an op was refused). */
  notice: string | null;
}

const initial: EditorState = {
  names: [],
  name: null,
  layout: null,
  selection: null,
  undo: [],
  redo: [],
  save: { state: "saved" },
  flash: { ids: [], key: 0 },
  live: false,
  notice: null,
};

export class EditorStore {
  private state: EditorState = initial;
  private listeners = new Set<() => void>();
  /** Requests go out one after the other, in the order of the changes. */
  private chain: Promise<unknown> = Promise.resolve();
  private pending = 0;
  /** Layouts (as stable JSON) the server will echo back for our own changes. */
  private expected: string[] = [];

  constructor(readonly api: Api) {}

  getState = (): EditorState => this.state;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private set(patch: Partial<EditorState>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }

  /** Loads the list of layouts and opens `want`, or the first one. */
  async init(want?: string | null): Promise<void> {
    try {
      const names = await this.api.listLayouts();
      this.set({ names });
      const name = want && names.includes(want) ? want : names[0] ?? null;
      if (name) await this.open(name);
    } catch (e) {
      this.set({ save: { state: "error", message: `Can't reach the server: ${msg(e)}` } });
    }
  }

  async refreshNames(): Promise<void> {
    try {
      this.set({ names: await this.api.listLayouts() });
    } catch {
      /* keep the old list */
    }
  }

  async open(name: string): Promise<void> {
    try {
      const layout = await this.api.getLayout(name);
      this.expected = [];
      this.set({ name, layout, selection: null, undo: [], redo: [], save: { state: "saved" }, notice: null });
    } catch (e) {
      this.set({ save: { state: "error", message: `Can't open ${name}: ${msg(e)}` } });
    }
  }

  async create(name: string): Promise<void> {
    const layout = newLayout(name);
    await this.api.putLayout(name, layout);
    await this.refreshNames();
    await this.open(name);
  }

  async remove(name: string): Promise<void> {
    await this.api.deleteLayout(name);
    await this.refreshNames();
    const next = this.state.names[0] ?? null;
    if (next) await this.open(next);
    else this.set({ name: null, layout: null, selection: null, undo: [], redo: [] });
  }

  select(id: string | null): void {
    if (id !== this.state.selection) this.set({ selection: id });
  }

  dismissNotice(): void {
    this.set({ notice: null });
  }

  /**
   * Applies `ops` here and sends them. Returns false (and says why) when the
   * core refuses them; nothing changes then.
   */
  commit(ops: Op[], select?: string | null): boolean {
    const { layout, name } = this.state;
    if (!layout || !name || ops.length === 0) return false;
    let res: { layout: Layout; inverse: Op[] };
    try {
      res = applyOps(layout, ops);
    } catch (e) {
      this.set({ notice: msg(e) });
      return false;
    }
    this.set({
      layout: res.layout,
      undo: [...this.state.undo, res.inverse],
      redo: [],
      notice: null,
      selection: this.keepSelection(res.layout, select === undefined ? this.state.selection : select),
    });
    this.send(name, ops, res.layout);
    return true;
  }

  undo(): void {
    this.step("undo");
  }

  redo(): void {
    this.step("redo");
  }

  private step(dir: "undo" | "redo") {
    const { layout, name } = this.state;
    const from = dir === "undo" ? this.state.undo : this.state.redo;
    if (!layout || !name || from.length === 0) return;
    const ops = from[from.length - 1];
    const rest = from.slice(0, -1);
    let res: { layout: Layout; inverse: Op[] };
    try {
      res = applyOps(layout, ops);
    } catch (e) {
      // Someone else changed what this step would undo: it can't be done any more.
      this.set({ [dir]: rest, notice: `Can't ${dir}: ${msg(e)}` } as Partial<EditorState>);
      return;
    }
    const other = dir === "undo" ? "redo" : "undo";
    this.set({
      layout: res.layout,
      [dir]: rest,
      [other]: [...this.state[other], res.inverse],
      notice: null,
      selection: this.keepSelection(res.layout, this.state.selection),
    } as Partial<EditorState>);
    this.send(name, ops, res.layout);
  }

  private keepSelection(layout: Layout, id: string | null): string | null {
    return id && layout.widgets[id] ? id : null;
  }

  private send(name: string, ops: Op[], after: Layout) {
    this.pending++;
    this.expected.push(stableStringify(after));
    if (this.expected.length > 50) this.expected.shift();
    this.set({ save: { state: "saving" } });
    this.chain = this.chain
      .then(() => this.api.postOps(name, ops))
      .then(
        () => {
          this.pending--;
          if (this.pending === 0 && this.state.save.state !== "error") this.set({ save: { state: "saved" } });
        },
        async (e) => {
          this.pending--;
          this.set({ save: { state: "error", message: `Not saved: ${msg(e)}` } });
          // Show what the server really has, so what's on screen isn't a lie.
          try {
            const layout = await this.api.getLayout(name);
            if (this.state.name === name) {
              this.expected = [];
              this.set({ layout, undo: [], redo: [], selection: this.keepSelection(layout, this.state.selection) });
            }
          } catch {
            /* the error above stays */
          }
        },
      );
  }

  /** Waits until every change sent so far is answered (for tests). */
  settled(): Promise<unknown> {
    return this.chain;
  }

  setLive(live: boolean): void {
    if (live !== this.state.live) this.set({ live });
    if (live) void this.refreshNames();
  }

  /** A change pushed by the server: ours coming back, or someone else's. */
  receive(m: LayoutMessage): void {
    if (m.name !== this.state.name) {
      if (!this.state.names.includes(m.name) || !m.layout) void this.refreshNames();
      return;
    }
    if (!m.layout) {
      // The open layout was deleted elsewhere.
      void this.refreshNames().then(() => {
        const next = this.state.names[0];
        if (next) void this.open(next);
        else this.set({ name: null, layout: null, selection: null, undo: [], redo: [] });
      });
      return;
    }
    const text = stableStringify(m.layout);
    const at = this.expected.indexOf(text);
    if (at >= 0) {
      // Our own change: everything before it is confirmed as well.
      this.expected.splice(0, at + 1);
      return;
    }
    if (text === stableStringify(this.state.layout)) return;
    const ids = changedIds(this.state.layout, m.layout);
    this.set({
      layout: m.layout,
      selection: this.keepSelection(m.layout, this.state.selection),
      flash: { ids, key: this.state.flash.key + 1 },
    });
  }
}

function msg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function useEditor<T>(store: EditorStore, pick: (s: EditorState) => T): T {
  return useSyncExternalStore(store.subscribe, () => pick(store.getState()));
}
