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
import { TEMPLATES, TAB_ROW_HEIGHT, prop } from "./catalog.js";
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
  OnTabSelected: ["index", "page"],
  OnRowClick: ["row", "data", "index", "button"],
  OnRowUpdate: ["row", "data", "index"],
  OnSelect: ["value", "text"],
};

/** The scripts the generated helpers call, not the game. */
const HELPER_SCRIPTS: ScriptName[] = ["OnTabSelected", "OnRowClick", "OnRowUpdate", "OnSelect"];

export function handlersTableName(layout: Layout): string {
  return layout.handlers || `${layout.name}Handlers`;
}

export interface HandlerUse {
  name: string;
  uses: { widget: string; script: ScriptName; note?: string }[];
}

/** Every bound handler, in tree order, each with where it's used. */
export function boundHandlers(layout: Layout): HandlerUse[] {
  const byName = new Map<string, HandlerUse>();
  for (const id of treeOrder(layout)) {
    const w = layout.widgets[id];
    for (const [script, b] of Object.entries(w.scripts ?? {})) {
      if (!b?.handler) continue;
      let h = byName.get(b.handler);
      if (!h) byName.set(b.handler, (h = { name: b.handler, uses: [] }));
      h.uses.push({ widget: id, script: script as ScriptName, note: b.note });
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
  for (const u of h.uses) if (u.note) lines.push(...comment("", u.note));
  const args = ["self", ...SCRIPT_ARGS[h.uses[0].script]];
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
};

/** The Lua expression of the frame a widget's anchors place (a multi-line EditBox is placed by its panel). */
function placed(w: Widget): string {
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
  const body: string[] = [];
  const later: string[] = []; // points on frames made after the frame they place
  const start: string[] = []; // start states, once every frame exists

  const ref = (w: Widget, target: string | undefined): string => {
    if (target === "UIParent") return "UIParent";
    if (target === undefined || target === "$parent" || target === "") return w.parent ? placed(layout.widgets[w.parent]) : "parent";
    return placed(layout.widgets[target]);
  };
  const targetId = (w: Widget, a: Anchor): string | null => {
    if (a.relativeTo === "UIParent") return null;
    if (a.relativeTo === undefined || a.relativeTo === "$parent" || a.relativeTo === "") return w.parent ?? null;
    return a.relativeTo;
  };

  for (const id of order) {
    const w = layout.widgets[id];
    const v = `f.${id}`;
    const pv = w.parent ? placed(layout.widgets[w.parent]) : "parent";
    const g = globalNameOf(layout, w);
    const gs = g ? luaString(g) : "nil";
    const out: string[] = [];
    const hooked = new Set<ScriptName>(); // scripts the built-in behaviour already set
    const multi = w.type === "EditBox" && prop<boolean>(w, "multiLine") === true;
    const templated = !!TEMPLATES[w.type] && !multi;

    const what: string[] = [w.type];
    if (w.type === "Tabs") {
      const pages = w.children.filter((c) => layout.widgets[c]?.type === "Frame");
      if (pages.length) what.push(`pages: ${pages.join(", ")}`);
    }
    out.push(`${I}-- ${id} (${what.join("; ")})`);

    // made
    if (w.type === "Text") {
      out.push(`${I}${v} = ${pv}:CreateFontString(${gs}, ${luaString(prop(w, "layer"))}, ${luaString(prop(w, "font"))})`);
    } else if (w.type === "Texture") {
      out.push(`${I}${v} = ${pv}:CreateTexture(${gs}, ${luaString(prop(w, "layer"))})`);
    } else if (multi) {
      use("MakeTextArea");
      out.push(`${I}${v} = MakeTextArea(${pv}, ${gs})`);
    } else {
      const template = TEMPLATES[w.type] ?? (w.type === "Frame" && prop(w, "backdrop") === "tooltip" ? "BackdropTemplate" : undefined);
      out.push(`${I}${v} = CreateFrame(${luaString(FRAME_TYPE[w.type])}, ${gs}, ${pv}${template ? ", " + luaString(template) : ""})`);
    }
    made.add(id);
    const pl = placed(w);

    // size: the sides the anchors don't set
    const st = stretched[id] ?? { x: false, y: false };
    const r = rects[id];
    const isPage = w.anchors.length === 0 && !!w.parent && layout.widgets[w.parent].type === "Tabs" && w.type === "Frame";
    if (!isPage) {
      const sw = st.x ? undefined : w.type === "Text" ? w.size?.w : r.w;
      const sh = st.y ? undefined : w.type === "Text" ? w.size?.h : r.h;
      if (sw !== undefined && sh !== undefined) out.push(`${I}${pl}:SetSize(${luaNumber(sw)}, ${luaNumber(sh)})`);
      else if (sw !== undefined) out.push(`${I}${pl}:SetWidth(${luaNumber(sw)})`);
      else if (sh !== undefined) out.push(`${I}${pl}:SetHeight(${luaNumber(sh)})`);
    }

    // points
    const anchors = effectiveAnchors(w.anchors);
    if (isPage) {
      out.push(`${I}${pl}:SetPoint("TOPLEFT", ${pv}, "TOPLEFT", 0, -${TAB_ROW_HEIGHT}) -- a page fills the area under the tabs`);
      out.push(`${I}${pl}:SetPoint("BOTTOMRIGHT", ${pv}, "BOTTOMRIGHT", 0, 0)`);
    } else if (anchors.length === 0) {
      out.push(`${I}${pl}:SetPoint("CENTER", ${pv}, "CENTER", 0, 0)`);
    } else {
      for (const a of anchors) {
        const line = `${pl}:SetPoint(${luaString(a.point)}, ${ref(w, a.relativeTo)}, ${luaString(a.relativePoint ?? a.point)}, ${luaNumber(a.x ?? 0)}, ${luaNumber(a.y ?? 0)})`;
        const t = targetId(w, a);
        if (t && !made.has(t)) later.push(`${I}${line}`);
        else out.push(`${I}${line}`);
      }
    }

    // properties and built-in behaviour
    const strata = prop<string>(w, "strata");
    if (strata) out.push(`${I}${pl}:SetFrameStrata(${luaString(strata)})`);
    const alpha = Number(prop(w, "alpha"));
    if (Number.isFinite(alpha) && alpha !== 1) out.push(`${I}${pl}:SetAlpha(${luaNumber(alpha)})`);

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
        if (prop<boolean>(w, "escapeCloses") !== false && g) {
          use("CloseOnEscape");
          out.push(`${I}CloseOnEscape(${luaString(g)})`);
        }
        break;
      }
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
        if (prop<boolean>(w, "movable")) {
          use("MakeDraggable");
          out.push(`${I}MakeDraggable(${v})`);
          hooked.add("OnDragStart");
          hooked.add("OnDragStop");
        }
        break;
      }
      case "Button":
        out.push(`${I}${v}:SetText(${luaString(String(prop(w, "text") ?? ""))})`);
        if (prop<boolean>(w, "disabled")) out.push(`${I}${v}:Disable()`);
        break;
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
        const rh = Number(prop(w, "rowHeight")) || 18;
        const flag = (k: string) => (prop<boolean>(w, k) !== false ? "true" : "false");
        const hn = (s: ScriptName) => (w.scripts[s]?.handler ? luaString(w.scripts[s]!.handler) : "nil");
        out.push(
          `${I}MakeScrollList(${v}, ${luaNumber(rh)}, ${luaString(prop(w, "font"))}, { stripes = ${flag("stripes")}, selectable = ${flag("selectable")}, backdrop = ${flag("backdrop")} }, h, ${hn("OnRowUpdate")}, ${hn("OnRowClick")})`,
        );
        hooked.add("OnSizeChanged");
        const items = (prop<string[]>(w, "items") ?? []).map(String);
        if (items.length) start.push(`${I}${v}:SetData({ ${items.map(luaString).join(", ")} })`);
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
        out.push(`${I}MakeTabs(${v}, { ${titles.map(luaString).join(", ")} }, h, ${hn ? luaString(hn) : "nil"})`);
        const pages = w.children.filter((c) => layout.widgets[c]?.type === "Frame");
        start.push(`${I}${v}.pages = { ${pages.map((p) => `f.${p}`).join(", ")} }`);
        start.push(`${I}${v}:Select(${luaNumber(Number(prop(w, "selected")) || 1)})`);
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
    }

    const tip = prop<string>(w, "tooltip");
    if (tip) {
      use("AddTooltip");
      out.push(`${I}AddTooltip(${v}, ${luaString(tip)})`);
      hooked.add("OnEnter");
      hooked.add("OnLeave");
    }

    // scripts, forwarded to the handlers (HookScript keeps a template's or the built-in script)
    for (const [script, b] of Object.entries(w.scripts ?? {}) as [ScriptName, { handler: string }][]) {
      if (!b?.handler || HELPER_SCRIPTS.includes(script)) continue;
      use("Call");
      const how = templated || hooked.has(script) ? "HookScript" : "SetScript";
      out.push(`${I}${v}:${how}(${luaString(script)}, function(self, ...) Call(h, ${luaString(b.handler)}, self, ...) end)`);
    }

    if (prop<boolean>(w, "hidden")) out.push(`${I}${pl}:Hide()`);
    body.push(out.join("\n"));
  }

  // the file
  const lines: string[] = [];
  lines.push(`-- Generated by WoW UI Designer from ${name}.layout.json. Don't edit: change the layout and generate again.`);
  lines.push(`-- ${layout.addon ? `Addon: ${layout.addon}. ` : ""}Handlers: ns.${table} (${name}Handlers.lua).`);
  lines.push(`local _, ns = ...`);
  lines.push(`ns.Layouts = ns.Layouts or {}`);
  lines.push(`ns.Layouts.${name} = {}`);
  lines.push("");
  for (const hname of HELPER_ORDER) {
    if (!used.has(hname)) continue;
    lines.push(HELPERS[hname]);
    lines.push("");
  }
  lines.push(`-- Builds the window; returns a table of its frames by id. h: the handlers`);
  lines.push(`-- table (default ns.${table}).`);
  lines.push(`function ns.Layouts.${name}.Create(parent, h)`);
  lines.push(`${I}parent = parent or UIParent`);
  lines.push(`${I}h = h or ns.${table} or {}`);
  lines.push(`${I}local f = {}`);
  for (const b of body) {
    lines.push("");
    lines.push(b);
  }
  if (later.length) {
    lines.push("");
    lines.push(`${I}-- points on frames made after the frames they place`);
    lines.push(...later);
  }
  if (start.length) {
    lines.push("");
    lines.push(`${I}-- start states`);
    lines.push(...start);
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
