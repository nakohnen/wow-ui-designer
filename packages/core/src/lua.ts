// The Lua generator: a layout becomes two files for the addon.
//
// <name>.lua, always regenerated: ns.Layouts.<name>.Create(parent, h)
// builds the frames with plain CreateFrame calls (the catalog's templates),
// SetPoint/SetSize, properties, built-in behaviour (move, resize, Escape,
// tooltips, tabs, lists, dropdowns) and scripts forwarded to the handlers
// table h (default ns.<handlers>). It returns a table of the frames by id.
//
// <name>Handlers.lua: stubs for every bound handler, written only when the
// addon has none yet; given the file as it is, only stubs for handlers it
// lacks are appended at its end, nothing else changes.

import type { Anchor, GeneratedLua, Layout, ScriptName, Widget } from "./types.js";
import { TEMPLATES, GRIP_INSET, isTextLike, prop, tabRowHeight, tableColumns } from "./catalog.js";
import { parseItemSample } from "./money.js";
import { barRoom, tableHeaderHeight, tableRowHeight } from "./table.js";
import { itemSlotSize, itemSlotSpacing } from "./itemGrid.js";
import { stateControlled } from "./states.js";
import { gameFrameOf, gameInfo } from "./gameInfo.js";
import { gameTabRects } from "./gameFrames.js";
import { HELPERS, HELPER_NEEDS, HELPER_ORDER, type HelperName } from "./luaHelpers.js";
import { treeOrder } from "./model.js";
import { computeRectsDetailed, effectiveAnchors } from "./rects.js";
import { dropdownItems, parseColor } from "./svg.js";
import { validate } from "./validate.js";

// ---------------------------------------------------------------------------
// Lua text

/** A Lua string literal. */
export function luaString(s: string): string {
  let out = '"';
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (ch === "\\") out += "\\\\";
    else if (ch === '"') out += '\\"';
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (c < 32 || c === 127) out += "\\" + c;
    else out += ch;
  }
  return out + '"';
}

/** A Lua number (at most 3 decimals). */
export function luaNumber(v: number): string {
  if (!Number.isFinite(v)) return "0";
  const r = Math.round(v * 1000) / 1000;
  return Object.is(r, -0) ? "0" : String(r);
}

/** A texture as Lua: a file id stays a number, a path a string. */
function luaTexture(t: unknown): string {
  return typeof t === "number" ? luaNumber(t) : luaString(String(t ?? ""));
}

function colorArgs(c: unknown, fallback: string): string {
  const { hex, alpha } = parseColor(c, fallback);
  const ch = (i: number) => luaNumber(parseInt(hex.slice(i, i + 2), 16) / 255);
  return `${ch(1)}, ${ch(3)}, ${ch(5)}, ${luaNumber(alpha)}`;
}

/** Comment lines, each starting with "-- ". */
function comment(indent: string, text: string): string[] {
  return text.split("\n").map((l) => `${indent}-- ${l}`.trimEnd());
}

// ---------------------------------------------------------------------------
// handlers

/** What each script's handler is called with (after self). */
const SCRIPT_ARGS: Record<ScriptName, string[]> = {
  OnClick: ["button", "down"],
  OnEnter: ["motion"],
  OnLeave: ["motion"],
  OnShow: [],
  OnHide: [],
  OnMouseDown: ["button"],
  OnMouseUp: ["button"],
  OnMouseWheel: ["delta"],
  OnDragStart: ["button"],
  OnDragStop: [],
  OnTextChanged: ["userInput"],
  OnEnterPressed: [],
  OnEscapePressed: [],
  OnEditFocusGained: [],
  OnEditFocusLost: [],
  OnValueChanged: ["value", "userInput"],
  OnUpdate: ["elapsed"],
  OnSizeChanged: ["width", "height"],
  OnReceiveDrag: [],
  OnTabSelected: ["index", "page"],
  OnRowClick: ["row", "data", "index", "button"],
  OnRowUpdate: ["row", "data", "index"],
  OnRowEnter: ["row", "data", "index"],
  OnSortChanged: ["column", "descending"],
  OnSlotUpdate: ["slot", "data", "index"],
  OnSlotClick: ["slot", "data", "index", "button"],
  OnSlotEnter: ["slot", "data", "index"],
  OnSlotDragStart: ["slot", "data", "index", "button"],
  OnSlotDragStop: ["slot", "data", "index"],
  OnSelect: ["value", "text"],
  OnResized: ["width", "height"],
  OnAttached: [],
};

/** The scripts the generated helpers call, not the game. */
const HELPER_SCRIPTS: ScriptName[] = ["OnTabSelected", "OnRowClick", "OnRowUpdate", "OnRowEnter", "OnSortChanged",
  "OnSlotUpdate", "OnSlotClick", "OnSlotEnter", "OnSlotDragStart", "OnSlotDragStop", "OnSelect", "OnResized", "OnAttached"];

export function handlersTableName(layout: Layout): string {
  return layout.handlers || `${layout.name}Handlers`;
}

export interface HandlerUse {
  name: string;
  /** script "builder": a Custom widget's builder, called (frame, f). */
  uses: { widget: string; script: ScriptName | "builder"; note?: string }[];
}

/** Every bound handler, in tree order, each with where it's used. */
export function boundHandlers(layout: Layout): HandlerUse[] {
  const byName = new Map<string, HandlerUse>();
  for (const id of treeOrder(layout)) {
    const w = layout.widgets[id];
    const add = (name: string, script: ScriptName | "builder", note?: string) => {
      let h = byName.get(name);
      if (!h) byName.set(name, (h = { name, uses: [] }));
      h.uses.push({ widget: id, script, note });
    };
    if (w.type === "Custom") {
      const b = String(prop(w, "builder") ?? "");
      if (b) add(b, "builder", "Draws into the frame (f: the layout's frames by id).");
    }
    for (const [script, b] of Object.entries(w.scripts ?? {})) {
      if (!b?.handler) continue;
      add(b.handler, script as ScriptName, b.note);
    }
  }
  return [...byName.values()];
}

/** Whether the handlers file's text already has this handler. */
export function hasHandler(text: string, name: string): boolean {
  const n = name.replace(/[$^\\.*+?()[\]{}|]/g, "\\$&");
  return new RegExp(`(?:[.:]${n}\\s*[(=]|\\[\\s*["']${n}["']\\s*\\]\\s*=|\\bfunction\\s+${n}\\s*\\()`).test(text);
}

function stub(h: HandlerUse): string {
  const lines: string[] = [];
  lines.push(`-- ${h.uses.map((u) => `${u.widget} ${u.script}`).join(", ")}`);
  for (const note of new Set(h.uses.map((u) => u.note).filter((x): x is string => !!x))) lines.push(...comment("", note));
  const first = h.uses[0].script;
  const args = first === "builder" ? ["frame", "f"] : ["self", ...SCRIPT_ARGS[first]];
  lines.push(`function H.${h.name}(${args.join(", ")})`);
  lines.push("end");
  return lines.join("\n");
}

function handlersFile(layout: Layout, existing: string | undefined): string {
  const handlers = boundHandlers(layout);
  const table = handlersTableName(layout);
  if (existing !== undefined && existing.trim() !== "") {
    const missing = handlers.filter((h) => !hasHandler(existing, h.name));
    if (!missing.length) return existing;
    const sep = existing.endsWith("\n\n") ? "" : existing.endsWith("\n") ? "\n" : "\n\n";
    return existing + sep + missing.map(stub).join("\n\n") + "\n";
  }
  const head = [
    `-- Handlers for the ${layout.name} layout (${layout.name}.layout.json). This file is yours:`,
    `-- WoW UI Designer only adds stubs for new handlers at its end and never changes the rest.`,
    `local _, ns = ...`,
    `ns.${table} = ns.${table} or {}`,
    `local H = ns.${table}`,
  ].join("\n");
  return head + "\n" + (handlers.length ? "\n" + handlers.map(stub).join("\n\n") + "\n" : "");
}

// ---------------------------------------------------------------------------
// the layout file

const FRAME_TYPE: Record<string, string> = {
  Window: "Frame", Frame: "Frame", Button: "Button", CheckButton: "CheckButton", EditBox: "EditBox",
  ScrollList: "Frame", Slider: "Slider", StatusBar: "StatusBar", Tabs: "Frame", Dropdown: "Button",
  ResizeGrip: "Button", Table: "Frame", Custom: "Frame", ItemSlot: "Button", ItemGrid: "Frame",
};

/**
 * The Lua expression of the frame a widget's anchors place (a multi-line
 * EditBox is placed by its panel). As a parent: a GameTab's children go on
 * its panel.
 */
function placed(w: Widget, asParent = false): string {
  if (asParent && w.type === "GameTab") return `f.${w.id}.panel`;
  return w.type === "EditBox" && prop<boolean>(w, "multiLine") ? `f.${w.id}.box` : `f.${w.id}`;
}

/** The global name a widget's frame gets (a Window closing with Escape needs one). */
export function globalNameOf(layout: Layout, w: Widget): string | null {
  if (w.globalName) return w.globalName;
  if (w.type === "Window" && prop<boolean>(w, "escapeCloses") !== false) return layout.name + w.id.charAt(0).toUpperCase() + w.id.slice(1);
  return null;
}

export function generateLua(layout: Layout, opts: { existingHandlers?: string } = {}): GeneratedLua {
  const errors = validate(layout).filter((i) => i.level === "error");
  if (errors.length) {
    throw new Error(
      "The layout has errors; fix them before generating Lua:\n" +
        errors.map((e) => `- ${e.widget ? e.widget + ": " : ""}${e.message}`).join("\n"),
    );
  }
  const { rects, stretched } = computeRectsDetailed(layout);
  const name = layout.name;
  const table = handlersTableName(layout);
  const order = treeOrder(layout);
  const made = new Set<string>();
  const used = new Set<HelperName>();
  const use = (h: HelperName) => {
    used.add(h);
    for (const n of HELPER_NEEDS[h] ?? []) use(n);
  };
  const I = "  ";

  // Own frames are built in Create; the additions to each game frame once
  // that frame exists (a group per GameFrame, "" for the own frames).
  interface Group { body: string[]; later: string[]; start: string[]; regions: Map<string, string>; last: string[] }
  const groups = new Map<string, Group>();
  const group = (g: string): Group => {
    let x = groups.get(g);
    if (!x) groups.set(g, (x = { body: [], later: [], start: [], regions: new Map(), last: [] }));
    return x;
  };
  group("");
  const groupOf = (id: string | null): string => (id ? (gameFrameOf(layout, id) ?? "") : "");

  /** The Lua local for a region of a game frame (made at the start of its group). */
  const regionVar = (gf: string, region: string): string => {
    const g = group(gf);
    const v = `region_${gf}_${region}`;
    if (!g.regions.has(region)) g.regions.set(region, v);
    return v;
  };

  const ref = (w: Widget, a: Anchor): string => {
    const target = a.relativeTo;
    if (target === "UIParent") return "UIParent";
    let tid: string | null;
    if (target === undefined || target === "$parent" || target === "") {
      if (!w.parent) return "parent";
      const p = layout.widgets[w.parent];
      if (p.type === "GameTab") return placed(p, true);
      tid = w.parent;
    } else tid = target;
    const t = layout.widgets[tid];
    if (a.region && t.type === "GameFrame") return regionVar(t.id, a.region);
    return placed(t);
  };
  const targetId = (w: Widget, a: Anchor): string | null => {
    if (a.relativeTo === "UIParent") return null;
    if (a.relativeTo === undefined || a.relativeTo === "$parent" || a.relativeTo === "") return w.parent ?? null;
    return a.relativeTo;
  };

  for (const id of order) {
    const w = layout.widgets[id];
    const g = groupOf(id);
    const grp = group(g);
    const v = `f.${id}`;
    const parentW = w.parent ? layout.widgets[w.parent] : undefined;
    const pv = parentW ? placed(parentW, true) : "parent";
    const gn = globalNameOf(layout, w);
    const gs = gn ? luaString(gn) : "nil";
    const out: string[] = [];
    const hooked = new Set<ScriptName>(); // scripts the built-in behaviour already set
    const multi = w.type === "EditBox" && prop<boolean>(w, "multiLine") === true;
    // a template's (or the game's) scripts stay: those are hooked, not set
    const templated = (!!TEMPLATES[w.type] && !multi) || w.type === "GameFrame" || w.type === "GameTab";

    const what: string[] = [w.type];
    if (w.type === "Tabs" || w.type === "GameTab") {
      const pages = w.children.filter((c) => layout.widgets[c]?.type === "Frame");
      if (pages.length) what.push(`pages: ${pages.join(", ")}`);
    }
    if (w.type === "GameFrame") what.push(`the game's ${gameInfo(w).name}, not created here`);
    out.push(`${I}-- ${id} (${what.join("; ")})`);

    // made
    if (w.type === "GameFrame") {
      out.push(`${I}${v} = game`);
      if (w.children.some((c) => layout.widgets[c]?.type === "GameTab") && gameInfo(w).tabSystem === "panelTemplates")
        out.push(`${I}local gameParts = { game:GetChildren() } -- the game's own parts, before the additions`);
    } else if (w.type === "GameTab") {
      const info = gameInfo(parentW!);
      const template = info.spec?.tabTemplate ?? (info.tabSystem === "displayMode" ? "AuctionHouseFrameDisplayModeTabTemplate" : "PanelTabButtonTemplate");
      const hn = w.scripts.OnTabSelected?.handler;
      use("AddGameTab");
      out.push(
        `${I}${v} = AddGameTab(${placed(parentW!)}, ${luaString(info.tabSystem)}, ${luaString(`${name}.${id}`)}, ${luaString(String(prop(w, "text") ?? ""))}, ${luaString(String(prop(w, "title") ?? ""))}, ${luaString(template)}, ${luaNumber(info.spec?.tabGap ?? 3)}, ${info.tabSystem === "panelTemplates" ? "gameParts" : "nil"}, h, ${hn ? luaString(hn) : "nil"})`,
      );
    } else if (isTextLike(w.type)) {
      out.push(`${I}${v} = ${pv}:CreateFontString(${gs}, ${luaString(prop(w, "layer"))}, ${luaString(prop(w, "font"))})`);
    } else if (w.type === "Texture") {
      out.push(`${I}${v} = ${pv}:CreateTexture(${gs}, ${luaString(prop(w, "layer"))})`);
    } else if (multi) {
      use("MakeTextArea");
      out.push(`${I}${v} = MakeTextArea(${pv}, ${gs})`);
    } else {
      const template = TEMPLATES[w.type] ?? ((w.type === "Frame" || w.type === "Custom") && prop(w, "backdrop") === "tooltip" ? "BackdropTemplate" : undefined);
      out.push(`${I}${v} = CreateFrame(${luaString(FRAME_TYPE[w.type])}, ${gs}, ${pv}${template ? ", " + luaString(template) : ""})`);
    }
    made.add(id);
    const pl = placed(w);
    const placedHere = w.type !== "GameFrame" && w.type !== "GameTab"; // the game places those (the tab: its row)

    // size: the sides the anchors don't set
    const st = stretched[id] ?? { x: false, y: false };
    const r = rects[id];
    const anchors = effectiveAnchors(w.anchors);
    const isPage = anchors.length === 0 && !!parentW && (parentW.type === "Tabs" || parentW.type === "GameTab") && w.type === "Frame";
    if (placedHere && !isPage) {
      const sw = st.x ? undefined : isTextLike(w.type) ? w.size?.w : r.w;
      const sh = st.y ? undefined : isTextLike(w.type) ? w.size?.h : r.h;
      if (sw !== undefined && sh !== undefined) out.push(`${I}${pl}:SetSize(${luaNumber(sw)}, ${luaNumber(sh)})`);
      else if (sw !== undefined) out.push(`${I}${pl}:SetWidth(${luaNumber(sw)})`);
      else if (sh !== undefined) out.push(`${I}${pl}:SetHeight(${luaNumber(sh)})`);
    }

    // points
    if (!placedHere) {
      // (none)
    } else if (isPage && parentW!.type === "Tabs") {
      out.push(`${I}${pl}:SetPoint("TOPLEFT", ${pv}, "TOPLEFT", 0, -${luaNumber(tabRowHeight(parentW!))}) -- a page fills the area under the tabs`);
      out.push(`${I}${pl}:SetPoint("BOTTOMRIGHT", ${pv}, "BOTTOMRIGHT", 0, 0)`);
    } else if (isPage) {
      // a GameTab's page fills the game frame's content region (its panel covers the frame)
      const reg = gameInfo(layout.widgets[parentW!.parent!]).spec?.regions.find((x) => x.name === "content");
      if (reg && reg.anchors.length) {
        reg.anchors.forEach((a, i) =>
          out.push(`${I}${pl}:SetPoint(${luaString(a.point)}, ${pv}, ${luaString(a.relativePoint ?? a.point)}, ${luaNumber(a.x ?? 0)}, ${luaNumber(a.y ?? 0)})${i === 0 ? " -- the game frame's content region" : ""}`),
        );
        if (reg.size?.w !== undefined) out.push(`${I}${pl}:SetWidth(${luaNumber(reg.size.w)})`);
        if (reg.size?.h !== undefined) out.push(`${I}${pl}:SetHeight(${luaNumber(reg.size.h)})`);
      } else out.push(`${I}${pl}:SetAllPoints(${pv})`);
    } else if (anchors.length === 0 && w.type === "ResizeGrip") {
      out.push(`${I}${pl}:SetPoint("BOTTOMRIGHT", ${pv}, "BOTTOMRIGHT", ${-GRIP_INSET}, ${GRIP_INSET})`);
    } else if (anchors.length === 0) {
      out.push(`${I}${pl}:SetPoint("CENTER", ${pv}, "CENTER", 0, 0)`);
    } else {
      for (const a of anchors) {
        const line = `${pl}:SetPoint(${luaString(a.point)}, ${ref(w, a)}, ${luaString(a.relativePoint ?? a.point)}, ${luaNumber(a.x ?? 0)}, ${luaNumber(a.y ?? 0)})`;
        const t = targetId(w, a);
        const tg = groupOf(t);
        if (tg !== g && t !== null) group(tg).later.push(`${I}${line}`); // an own frame on a game frame's part: once that exists
        else if (t && !made.has(t)) grp.later.push(`${I}${line}`);
        else out.push(`${I}${line}`);
      }
    }

    // properties and built-in behaviour
    if (placedHere) {
      const strata = prop<string>(w, "strata");
      if (strata) out.push(`${I}${pl}:SetFrameStrata(${luaString(strata)})`);
      const alpha = Number(prop(w, "alpha"));
      if (Number.isFinite(alpha) && alpha !== 1) out.push(`${I}${pl}:SetAlpha(${luaNumber(alpha)})`);
    }

    switch (w.type) {
      case "Window": {
        out.push(`${I}${v}:SetToplevel(true)`);
        out.push(`${I}${v}:EnableMouse(true)`);
        if (prop<boolean>(w, "clamped") !== false) out.push(`${I}${v}:SetClampedToScreen(true)`);
        out.push(`${I}${v}.title = ${v}:CreateFontString(nil, "OVERLAY", "GameFontNormal")`);
        out.push(`${I}${v}.title:SetPoint("TOP", ${v}, "TOP", 0, -5)`);
        out.push(`${I}${v}.title:SetText(${luaString(String(prop(w, "title") ?? ""))})`);
        if (prop<boolean>(w, "closeButton") === false) out.push(`${I}if ${v}.CloseButton then ${v}.CloseButton:Hide() end`);
        if (prop<boolean>(w, "movable") !== false) {
          use("MakeMovable");
          out.push(`${I}MakeMovable(${v})`);
        }
        if (prop<boolean>(w, "resizable")) {
          use("MakeResizable");
          const num = (k: string) => luaNumber(Number(prop(w, k)) || 0);
          out.push(`${I}MakeResizable(${v}, ${num("minW")}, ${num("minH")}, ${num("maxW")}, ${num("maxH")})`);
        }
        if (prop<boolean>(w, "escapeCloses") !== false && gn) {
          use("CloseOnEscape");
          out.push(`${I}CloseOnEscape(${luaString(gn)})`);
        }
        break;
      }
      case "Custom":
      case "Frame": {
        const bd = prop<string>(w, "backdrop");
        if (bd === "dark") {
          use("AddPanel");
          out.push(`${I}AddPanel(${v}, 0, 0, 0, 0.6, 0.478, 0.384, 0.208, 1)`);
        } else if (bd === "inset") {
          use("AddPanel");
          out.push(`${I}AddPanel(${v}, 0, 0, 0, 0.75, 0.235, 0.235, 0.235, 1)`);
        } else if (bd === "tooltip") {
          out.push(`${I}if ${v}.SetBackdrop then`);
          out.push(`${I}${I}${v}:SetBackdrop({`);
          out.push(`${I}${I}${I}bgFile = "Interface\\\\Tooltips\\\\UI-Tooltip-Background",`);
          out.push(`${I}${I}${I}edgeFile = "Interface\\\\Tooltips\\\\UI-Tooltip-Border",`);
          out.push(`${I}${I}${I}tile = true, tileSize = 16, edgeSize = 16,`);
          out.push(`${I}${I}${I}insets = { left = 4, right = 4, top = 4, bottom = 4 },`);
          out.push(`${I}${I}})`);
          out.push(`${I}${I}${v}:SetBackdropColor(0.035, 0.035, 0.08, 0.92)`);
          out.push(`${I}end`);
        }
        if (prop<boolean>(w, "mouse")) out.push(`${I}${v}:EnableMouse(true)`);
        if (w.type === "Custom") {
          const b = String(prop(w, "builder") ?? "");
          if (b) {
            use("Call");
            grp.last.push(`${I}Call(h, ${luaString(b)}, ${v}, f) -- ${id}: the addon draws into it`);
          }
          break;
        }
        if (prop<boolean>(w, "movable")) {
          use("MakeDraggable");
          out.push(`${I}MakeDraggable(${v})`);
          hooked.add("OnDragStart");
          hooked.add("OnDragStop");
        }
        break;
      }
      case "Button": {
        out.push(`${I}${v}:SetText(${luaString(String(prop(w, "text") ?? ""))})`);
        const j = prop<string>(w, "justifyH");
        if (j === "LEFT" || j === "RIGHT") {
          // the template centres its text; 8 in from both edges, it sits at one side (and is cut when too long)
          out.push(`${I}do`);
          out.push(`${I}${I}local fs = ${v}:GetFontString()`);
          out.push(`${I}${I}fs:ClearAllPoints()`);
          out.push(`${I}${I}fs:SetPoint("LEFT", ${v}, "LEFT", 8, 0)`);
          out.push(`${I}${I}fs:SetPoint("RIGHT", ${v}, "RIGHT", -8, 0)`);
          out.push(`${I}${I}fs:SetJustifyH(${luaString(j)})`);
          out.push(`${I}${I}fs:SetWordWrap(false)`);
          out.push(`${I}end`);
        }
        if (prop<boolean>(w, "disabled")) out.push(`${I}${v}:Disable()`);
        if (prop<boolean>(w, "selected")) out.push(`${I}${v}:LockHighlight()`);
        break;
      }
      case "CheckButton":
        out.push(`${I}${v}.label = ${v}.Text or ${v}.text or ${v}:CreateFontString(nil, "ARTWORK")`);
        out.push(`${I}${v}.label:SetFontObject(${luaString(prop(w, "font"))})`);
        out.push(`${I}${v}.label:ClearAllPoints()`);
        out.push(`${I}${v}.label:SetPoint("LEFT", ${v}, "RIGHT", 0, 1)`);
        out.push(`${I}${v}.label:SetText(${luaString(String(prop(w, "text") ?? ""))})`);
        if (prop<boolean>(w, "checked")) out.push(`${I}${v}:SetChecked(true)`);
        if (prop<boolean>(w, "disabled")) out.push(`${I}${v}:Disable()`);
        break;
      case "EditBox": {
        if (!multi) out.push(`${I}${v}:SetAutoFocus(${prop<boolean>(w, "autoFocus") ? "true" : "false"})`);
        else if (prop<boolean>(w, "autoFocus")) out.push(`${I}${v}:SetAutoFocus(true)`);
        const font = prop<string>(w, "font");
        if (multi || font !== "ChatFontNormal") out.push(`${I}${v}:SetFontObject(${luaString(font)})`);
        const max = Number(prop(w, "maxLetters")) || 0;
        if (max > 0) out.push(`${I}${v}:SetMaxLetters(${luaNumber(max)})`);
        if (prop<boolean>(w, "numeric")) out.push(`${I}${v}:SetNumeric(true)`);
        const text = String(prop(w, "text") ?? "");
        if (text) out.push(`${I}${v}:SetText(${luaString(text)})`);
        if (!multi) {
          out.push(`${I}${v}:HookScript("OnEnterPressed", function(self) self:ClearFocus() end)`);
          out.push(`${I}${v}:HookScript("OnEscapePressed", function(self) self:ClearFocus() end)`);
        }
        hooked.add("OnEnterPressed");
        hooked.add("OnEscapePressed");
        break;
      }
      case "Text": {
        out.push(`${I}${v}:SetJustifyH(${luaString(prop(w, "justifyH"))})`);
        const jv = prop<string>(w, "justifyV");
        if (jv && jv !== "MIDDLE") out.push(`${I}${v}:SetJustifyV(${luaString(jv)})`);
        if (prop<boolean>(w, "wordWrap") === false) out.push(`${I}${v}:SetWordWrap(false)`);
        const c = prop<string>(w, "color");
        if (c) out.push(`${I}${v}:SetTextColor(${colorArgs(c, "#ffffff")})`);
        out.push(`${I}${v}:SetText(${luaString(String(prop(w, "text") ?? ""))})`);
        break;
      }
      case "Texture": {
        const tex = prop<string | number>(w, "texture");
        const c = prop<string>(w, "color");
        if (tex === "" || tex === undefined || tex === null) out.push(`${I}${v}:SetColorTexture(${colorArgs(c, "#ffffff40")})`);
        else {
          out.push(`${I}${v}:SetTexture(${typeof tex === "number" ? luaNumber(tex) : luaString(String(tex))})`);
          if (c && !/^#ffffff(ff)?$/i.test(c)) out.push(`${I}${v}:SetVertexColor(${colorArgs(c, "#ffffff")})`);
        }
        break;
      }
      case "ScrollList": {
        use("MakeScrollList");
        const itemRows = prop<string>(w, "rowStyle") === "item";
        const rh = Number(prop(w, "rowHeight")) || 18;
        const flag = (k: string) => (prop<boolean>(w, k) !== false ? "true" : "false");
        const hn = (s: ScriptName) => (w.scripts[s]?.handler ? luaString(w.scripts[s]!.handler) : "nil");
        out.push(
          `${I}MakeScrollList(${v}, ${luaNumber(rh)}, ${luaString(prop(w, "font"))}, { stripes = ${flag("stripes")}, selectable = ${flag("selectable")}, backdrop = ${flag("backdrop")}${itemRows ? ", items = true" : ""}, barRoom = ${luaNumber(barRoom(w))}, emptyText = ${luaString(String(prop(w, "emptyText") ?? ""))} }, h, ${hn("OnRowUpdate")}, ${hn("OnRowClick")})`,
        );
        hooked.add("OnSizeChanged");
        const items = (prop<string[]>(w, "items") ?? []).map(String);
        if (items.length && itemRows) {
          const lit = items.map((s) => {
            const it = parseItemSample(s);
            const val = it.value.trim() !== "" && /^-?\d+(\.\d+)?$/.test(it.value.trim()) ? luaNumber(Number(it.value)) : luaString(it.value);
            return `{ name = ${luaString(it.name)}, quality = ${luaNumber(it.quality)}, value = ${val}${it.icon ? `, icon = ${luaString(it.icon)}` : ""} }`;
          });
          grp.start.push(`${I}${v}:SetData({ ${lit.join(", ")} })`);
        } else if (items.length) grp.start.push(`${I}${v}:SetData({ ${items.map(luaString).join(", ")} })`);
        break;
      }
      case "Table": {
        use("MakeTable");
        const flag = (k: string) => (prop<boolean>(w, k) !== false ? "true" : "false");
        const hn = (s: ScriptName) => (w.scripts[s]?.handler ? luaString(w.scripts[s]!.handler) : "nil");
        const cols = tableColumns(w).map(
          (c) =>
            `${I}${I}{ key = ${luaString(c.key)}, title = ${luaString(c.title)}, width = ${luaNumber(c.width)}, minWidth = ${luaNumber(c.minWidth)}, justify = ${luaString(c.justify)}, kind = ${luaString(c.kind)}, sortable = ${c.sortable} },`,
        );
        const sortKey = String(prop(w, "sortColumn") ?? "");
        out.push(`${I}MakeTable(${v}, {`);
        out.push(...cols);
        out.push(
          `${I}}, { rowHeight = ${luaNumber(tableRowHeight(w))}, headerHeight = ${luaNumber(tableHeaderHeight(w))}, font = ${luaString(prop(w, "font"))}, headerFont = ${luaString(prop(w, "headerFont"))}, ` +
            `stripes = ${flag("stripes")}, selectable = ${flag("selectable")}, backdrop = ${flag("backdrop")}, sortable = ${flag("sortable")}, sortsItself = ${flag("sortsItself")}, ` +
            `emptyText = ${luaString(String(prop(w, "emptyText") ?? ""))}, barRoom = ${luaNumber(barRoom(w))}, fit = ${luaString(String(prop(w, "fit") ?? "share"))}${sortKey ? `, sortKey = ${luaString(sortKey)}, sortDown = ${prop<boolean>(w, "sortDescending") === true}` : ""} }, ` +
            `h, { update = ${hn("OnRowUpdate")}, click = ${hn("OnRowClick")}, enter = ${hn("OnRowEnter")}, sort = ${hn("OnSortChanged")} })`,
        );
        hooked.add("OnSizeChanged");
        hooked.add("OnMouseWheel");
        break;
      }
      case "ItemSlot": {
        use("MakeItemSlot");
        out.push(
          `${I}MakeItemSlot(${v}, { emptyTexture = ${luaTexture(prop(w, "emptyTexture"))}, border = ${prop<boolean>(w, "border") !== false}, countFont = ${luaString(prop(w, "font"))}, noteFont = ${luaString(prop(w, "noteFont"))} })`,
        );
        const note = String(prop(w, "note") ?? "");
        if (note) out.push(`${I}${v}:SetNote(${luaString(note)})`);
        if (prop<boolean>(w, "selected")) out.push(`${I}${v}:SetSelected(true)`);
        if (prop<boolean>(w, "ghost")) out.push(`${I}${v}:SetGhost(true)`);
        if (prop<boolean>(w, "arrow")) {
          const text = String(prop(w, "arrowText") ?? "");
          out.push(`${I}${v}:SetArrow(${text ? luaString(text) : "true"}, ${luaString(prop(w, "arrowDir") === "LEFT" ? "LEFT" : "RIGHT")})`);
        }
        if (prop<boolean>(w, "pulse")) out.push(`${I}${v}:SetPulse(true)`);
        break;
      }
      case "ItemGrid": {
        use("MakeItemGrid");
        const hn = (s: ScriptName) => (w.scripts[s]?.handler ? luaString(w.scripts[s]!.handler) : "nil");
        out.push(
          `${I}MakeItemGrid(${v}, { slotSize = ${luaNumber(itemSlotSize(w))}, spacing = ${luaNumber(itemSlotSpacing(w))}, barRoom = ${luaNumber(barRoom(w))}, ` +
            `emptyTexture = ${luaTexture(prop(w, "emptyTexture"))}, border = ${prop<boolean>(w, "border") !== false}, countFont = ${luaString(prop(w, "font"))}, ` +
            `selectable = ${prop<boolean>(w, "selectable") !== false}, backdrop = ${prop<boolean>(w, "backdrop") === true}, emptyText = ${luaString(String(prop(w, "emptyText") ?? ""))} }, ` +
            `h, { update = ${hn("OnSlotUpdate")}, click = ${hn("OnSlotClick")}, enter = ${hn("OnSlotEnter")}, drag = ${hn("OnSlotDragStart")}, dragStop = ${hn("OnSlotDragStop")} })`,
        );
        hooked.add("OnSizeChanged");
        hooked.add("OnMouseWheel");
        break;
      }
      case "Money": {
        use("FormatMoney");
        const icons = prop<string>(w, "coins") === "icons";
        const short = prop<boolean>(w, "short") === true;
        out.push(`${I}${v}:SetJustifyH(${luaString(prop(w, "justifyH"))})`);
        out.push(`${I}function ${v}:SetMoney(copper) self.copper = copper; self:SetText(FormatMoney(copper, ${icons}, ${short})) end`);
        out.push(`${I}${v}:SetMoney(${luaNumber(Number(prop(w, "money")) || 0)})`);
        break;
      }
      case "Slider": {
        use("MakeSlider");
        out.push(`${I}MakeSlider(${v}, ${luaString(prop(w, "orientation"))})`);
        out.push(`${I}${v}:SetMinMaxValues(${luaNumber(Number(prop(w, "min")) || 0)}, ${luaNumber(Number(prop(w, "max")) || 0)})`);
        out.push(`${I}${v}:SetValueStep(${luaNumber(Number(prop(w, "step")) || 1)})`);
        out.push(`${I}${v}:SetValue(${luaNumber(Number(prop(w, "value")) || 0)})`);
        break;
      }
      case "StatusBar": {
        use("MakeStatusBar");
        out.push(`${I}MakeStatusBar(${v}, ${colorArgs(prop(w, "color"), "#1fbf1f")})`);
        out.push(`${I}${v}:SetMinMaxValues(${luaNumber(Number(prop(w, "min")) || 0)}, ${luaNumber(Number(prop(w, "max")) || 0)})`);
        out.push(`${I}${v}:SetValue(${luaNumber(Number(prop(w, "value")) || 0)})`);
        const text = String(prop(w, "text") ?? "");
        if (text) out.push(`${I}${v}.text:SetText(${luaString(text)})`);
        break;
      }
      case "Tabs": {
        use("MakeTabs");
        const titles = (prop<string[]>(w, "tabs") ?? []).map(String);
        const hn = w.scripts.OnTabSelected?.handler;
        out.push(`${I}MakeTabs(${v}, { ${titles.map(luaString).join(", ")} }, ${luaNumber(tabRowHeight(w))}, h, ${hn ? luaString(hn) : "nil"})`);
        const pages = w.children.filter((c) => layout.widgets[c]?.type === "Frame");
        grp.start.push(`${I}${v}.pages = { ${pages.map((p) => `f.${p}`).join(", ")} }`);
        grp.start.push(`${I}${v}:Select(${luaNumber(Number(prop(w, "selected")) || 1)})`);
        break;
      }
      case "Dropdown": {
        use("MakeDropdown");
        const hn = w.scripts.OnSelect?.handler;
        out.push(`${I}MakeDropdown(${v}, h, ${hn ? luaString(hn) : "nil"})`);
        const items = dropdownItems(w).map((it) => `{ value = ${luaString(it.value)}, text = ${luaString(it.text)} }`);
        out.push(`${I}${v}:SetItems({ ${items.join(", ")} })`);
        const val = String(prop(w, "value") ?? "");
        if (val) out.push(`${I}${v}:SetValue(${luaString(val)})`);
        hooked.add("OnHide");
        break;
      }
      case "ResizeGrip": {
        use("MakeGrip");
        const num = (k: string) => luaNumber(Number(prop(w, k)) || 0);
        const target = parentW ? placed(parentW) : "parent";
        const game = parentW?.type === "GameFrame";
        let store = "nil";
        if (prop<boolean>(w, "remember")) {
          const sv = String(prop(w, "savedVariable") ?? "");
          if (sv) {
            // the addon's SavedVariables table, looked up each time (the game sets it when the addon loads)
            store = `function() if type(_G[${luaString(sv)}]) ~= "table" then _G[${luaString(sv)}] = {} end return _G[${luaString(sv)}] end`;
          } else {
            out.push(`${I}local kept_${id} = {} -- the size, for this session`);
            store = `function() return kept_${id} end`;
          }
        }
        const hn = w.scripts.OnResized?.handler;
        out.push(
          `${I}MakeGrip(${v}, ${target}, ${num("minW")}, ${num("minH")}, ${num("maxW")}, ${num("maxH")}, ${game}, ${store}, ${luaString(`${name}.${id}`)}, h, ${hn ? luaString(hn) : "nil"})`,
        );
        break;
      }
      case "GameFrame": {
        const hn = w.scripts.OnAttached?.handler;
        if (hn) {
          use("Call");
          grp.last.push(`${I}Call(h, ${luaString(hn)}, ${v}) -- everything on it is made`);
        }
        break;
      }
    }

    const tip = prop<string>(w, "tooltip");
    if (tip) {
      use("AddTooltip");
      out.push(`${I}AddTooltip(${v}, ${luaString(tip)})`);
      hooked.add("OnEnter");
      hooked.add("OnLeave");
    }

    // scripts, forwarded to the handlers (HookScript keeps a template's, the game's or the built-in script)
    for (const [script, b] of Object.entries(w.scripts ?? {}) as [ScriptName, { handler: string }][]) {
      if (!b?.handler || HELPER_SCRIPTS.includes(script)) continue;
      use("Call");
      const how = templated || hooked.has(script) ? "HookScript" : "SetScript";
      out.push(`${I}${v}:${how}(${luaString(script)}, function(self, ...) Call(h, ${luaString(b.handler)}, self, ...) end)`);
    }

    if (placedHere && prop<boolean>(w, "hidden")) out.push(`${I}${pl}:Hide()`);
    if (w.type === "GameTab" && prop<boolean>(w, "hidden")) out.push(`${I}${v}:Hide()`);
    grp.body.push(out.join("\n"));
  }

  // the regions of game frames that widgets anchor to
  for (const [gf, grp] of groups) {
    if (!gf || !grp.regions.size) continue;
    use("MakeRegion");
    const gw = layout.widgets[gf];
    const info = gameInfo(gw);
    const lines: string[] = [];
    for (const [region, v] of grp.regions) {
      const reg = info.spec?.regions.find((x) => x.name === region)!;
      const place: string[] = [];
      if (reg.anchors.length) {
        for (const a of reg.anchors)
          place.push(`r:SetPoint(${luaString(a.point)}, f.${gf}, ${luaString(a.relativePoint ?? a.point)}, ${luaNumber(a.x ?? 0)}, ${luaNumber(a.y ?? 0)})`);
        if (reg.size?.w !== undefined && reg.size?.h !== undefined) place.push(`r:SetSize(${luaNumber(reg.size.w)}, ${luaNumber(reg.size.h)})`);
        else if (reg.size?.w !== undefined) place.push(`r:SetWidth(${luaNumber(reg.size.w)})`);
        else if (reg.size?.h !== undefined) place.push(`r:SetHeight(${luaNumber(reg.size.h)})`);
      } else {
        // where the designer draws it (the last tab), from the frame's bottom left
        const fr = rects[gf];
        const rr = gameTabRects(info.spec, fr).pop()?.rect ?? { x: fr.x, y: fr.y + fr.h, w: 0, h: 0 };
        place.push(`r:SetPoint("TOPLEFT", f.${gf}, "BOTTOMLEFT", ${luaNumber(rr.x - fr.x)}, ${luaNumber(fr.y + fr.h - rr.y)})`);
        place.push(`r:SetSize(${luaNumber(rr.w)}, ${luaNumber(rr.h)})`);
      }
      lines.push(`${I}local ${v} = MakeRegion(f.${gf}, ${reg.key ? luaString(reg.key) : "nil"}, function(r) ${place.join("; ")} end) -- ${region}`);
    }
    grp.body.splice(1, 0, lines.join("\n")); // after f.<game frame> = game
  }

  // states: f:SetState(name), set up once the own frames are made (game frames' parts are set when they exist)
  const states = layout.states ?? [];
  if (states.length) {
    use("MakeStates");
    const val = (v: unknown) => (typeof v === "string" ? luaString(v) : typeof v === "number" ? luaNumber(v) : typeof v === "boolean" ? String(v) : "nil");
    const set = (ids: string[]) => `{ ${ids.map((id) => `${id} = true`).join(", ")} }`;
    const propsOf = (props: Record<string, Record<string, unknown>> | undefined) =>
      `{ ${Object.entries(props ?? {}).filter(([id]) => layout.widgets[id]).map(([id, o]) => `${id} = { ${Object.entries(o).map(([k, v]) => `${k} = ${val(v)}`).join(", ")} }`).join(", ")} }`;
    const lines = [`${I}MakeStates(f, {`];
    for (const st of states) {
      lines.push(`${I}${I}[${luaString(st.name)}] = { show = ${set(st.show ?? [])}, hide = ${set(st.hide ?? [])}, props = ${propsOf(st.props)} },`);
    }
    // the layout's own values of the props a state changes, to go back to
    const base: Record<string, Record<string, unknown>> = {};
    for (const st of states)
      for (const [id, o] of Object.entries(st.props ?? {})) {
        const w = layout.widgets[id];
        if (!w) continue;
        for (const k of Object.keys(o)) (base[id] ??= {})[k] = prop(w, k) ?? (k === "text" || k === "title" ? "" : k === "money" ? 0 : false);
      }
    // a widget a state hides shows again (as the layout has it) in the others
    for (const st of states)
      for (const id of st.hide ?? []) {
        const w = layout.widgets[id];
        if (w) (base[id] ??= {}).hidden = prop<boolean>(w, "hidden") === true;
      }
    lines.push(`${I}}, ${set([...stateControlled(layout)].filter((id) => layout.widgets[id]))}, ${propsOf(base)})`);
    const own = group("");
    own.last.unshift(lines.join("\n"));
    if (layout.startState) {
      own.last.push(`${I}f:SetState(${luaString(layout.startState)})`);
      for (const [gf, grp] of groups) if (gf) grp.last.push(`${I}f:SetState(${luaString(layout.startState)}) -- again, now that its parts exist`);
    }
  }

  // the file
  const lines: string[] = [];
  lines.push(`-- Generated by WoW UI Designer from ${name}.layout.json. Don't edit: change the layout and generate again.`);
  lines.push(`-- ${layout.addon ? `Addon: ${layout.addon}. ` : ""}Handlers: ns.${table} (${name}Handlers.lua).`);
  lines.push(`local _, ns = ...`);
  lines.push(`ns.Layouts = ns.Layouts or {}`);
  lines.push(`ns.Layouts.${name} = {}`);
  lines.push("");
  const gameGroups = [...groups.keys()].filter((g) => g !== "");
  if (gameGroups.length) use("WhenFrameExists");
  for (const hname of HELPER_ORDER) {
    if (!used.has(hname)) continue;
    lines.push(HELPERS[hname]);
    lines.push("");
  }
  const own = group("");
  const rootIsGame = layout.widgets[layout.root].type === "GameFrame";
  if (rootIsGame) {
    const info = gameInfo(layout.widgets[layout.root]);
    lines.push(`-- Adds to the game's ${info.name} (once it exists${info.addon ? `: ${info.addon} loads it` : ""});`);
    lines.push(`-- returns a table of the frames by id, filled in then. h: the handlers`);
  } else {
    lines.push(`-- Builds the window; returns a table of its frames by id. h: the handlers`);
  }
  lines.push(`-- table (default ns.${table}).`);
  lines.push(`function ns.Layouts.${name}.Create(parent, h)`);
  lines.push(`${I}parent = parent or UIParent`);
  lines.push(`${I}h = h or ns.${table} or {}`);
  lines.push(`${I}local f = {}`);
  const emit = (grp: Group, indent: string) => {
    const add = (s: string) => lines.push(s.split("\n").map((l) => (l ? indent + l : l)).join("\n"));
    for (const b of grp.body) {
      lines.push("");
      add(b);
    }
    if (grp.later.length) {
      lines.push("");
      add(`${I}-- points on frames made after the frames they place`);
      for (const l of grp.later) add(l);
    }
    if (grp.start.length) {
      lines.push("");
      add(`${I}-- start states`);
      for (const l of grp.start) add(l);
    }
    if (grp.last.length) {
      lines.push("");
      for (const l of grp.last) add(l);
    }
  };
  emit(own, "");
  for (const gf of gameGroups) {
    const info = gameInfo(layout.widgets[gf]);
    lines.push("");
    lines.push(`${I}-- the additions to ${info.name}, built once it exists`);
    lines.push(`${I}WhenFrameExists(${luaString(info.name)}, ${info.addon ? luaString(info.addon) : "nil"}, function(game)`);
    emit(group(gf), I);
    lines.push(`${I}end)`);
  }
  lines.push("");
  lines.push(`${I}return f`);
  lines.push("end");

  const layoutPath = `${name}.lua`;
  const handlersPath = `${name}Handlers.lua`;
  return {
    layoutFile: { path: layoutPath, text: lines.join("\n") + "\n" },
    handlersFile: { path: handlersPath, text: handlersFile(layout, opts.existingHandlers) },
    tocLines: [handlersPath, layoutPath],
  };
}
