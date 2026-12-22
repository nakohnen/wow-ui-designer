// Checks a layout: errors (it can't be generated or drawn right) and
// warnings (it works, but probably not as meant). Messages are short and
// say what to change, so a model working through MCP can act on them.

import type { Issue, Layout, PropSpec, ScriptName } from "./types.js";
import { CATALOG, COLUMN_KINDS, JUSTIFY_H, isRegion } from "./catalog.js";
import { FONTS, isKnownFont } from "./font.js";
import { POINTS, anchorTarget, isIdentifier } from "./model.js";
import { gameFrameOf, gameInfo } from "./gameInfo.js";
import { tabSystemTakesTabs } from "./gameFrames.js";
import { computeRectsDetailed } from "./rects.js";
import { STATE_PROPS } from "./states.js";

const COLOR = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

function checkPropType(spec: PropSpec, v: unknown): string | null {
  switch (spec.type) {
    case "string":
    case "texture":
      return typeof v === "string" || (spec.type === "texture" && typeof v === "number") ? null : "a text";
    case "number":
      return typeof v === "number" && Number.isFinite(v) ? null : "a number";
    case "boolean":
      return typeof v === "boolean" ? null : "true or false";
    case "color":
      return typeof v === "string" && (v === "" || COLOR.test(v)) ? null : "a colour like #ffd100 or #ffd10080";
    case "enum":
      return typeof v === "string" && (spec.options ?? []).includes(v) ? null : `one of ${(spec.options ?? []).map((o) => o || '""').join(", ")}`;
    case "font":
      // an unknown name is only a warning (below): the game has more fonts than the designer knows
      return typeof v === "string" && isIdentifier(v) ? null : `a font object's name, like ${Object.keys(FONTS).slice(0, 3).join(", ")}`;
    case "columns":
      return checkColumns(v);
    case "rows":
      return (typeof v === "number" && Number.isFinite(v) && v >= 0) || v === "fill" || v === "samples" ? null : 'a number of rows (0 or more), "fill" or "samples"';
    case "stringList":
      return Array.isArray(v) && v.every((x) => typeof x === "string") ? null : "a list of texts";
  }
  return null;
}

/** A Table's columns: a list of { key, title, width, justify, kind, sortable, sample }, keys unique Lua identifiers. */
function checkColumns(v: unknown): string | null {
  if (!Array.isArray(v)) return "a list of columns ({ key, title, width, justify, kind })";
  const keys = new Set<string>();
  for (const [i, c] of v.entries()) {
    const at = `column ${i + 1}`;
    if (!c || typeof c !== "object") return `a list of columns (${at} isn't one)`;
    const col = c as Record<string, unknown>;
    if (typeof col.key !== "string" || !isIdentifier(col.key)) return `a list of columns whose keys are Lua identifiers (${at}: ${JSON.stringify(col.key)})`;
    if (keys.has(col.key)) return `a list of columns with different keys (${col.key} is there twice)`;
    keys.add(col.key);
    if (col.title !== undefined && typeof col.title !== "string") return `a list of columns (${at}'s title must be a text)`;
    for (const k of ["width", "minWidth"])
      if (col[k] !== undefined && !(typeof col[k] === "number" && Number.isFinite(col[k]) && (col[k] as number) >= 0)) return `a list of columns (${at}'s ${k} must be a number, 0 or more)`;
    if (col.justify !== undefined && !JUSTIFY_H.includes(String(col.justify))) return `a list of columns (${at}'s justify must be one of ${JUSTIFY_H.join(", ")})`;
    if (col.kind !== undefined && !COLUMN_KINDS.includes(String(col.kind))) return `a list of columns (${at}'s kind must be one of ${COLUMN_KINDS.join(", ")})`;
    if (col.sortable !== undefined && typeof col.sortable !== "boolean") return `a list of columns (${at}'s sortable must be true or false)`;
    if (col.sample !== undefined && !(Array.isArray(col.sample) && col.sample.every((x) => typeof x === "string"))) return `a list of columns (${at}'s sample must be a list of texts)`;
  }
  return null;
}

export function validate(layout: Layout): Issue[] {
  const issues: Issue[] = [];
  const err = (message: string, widget?: string) => issues.push(widget ? { level: "error", widget, message } : { level: "error", message });
  const warn = (message: string, widget?: string) => issues.push(widget ? { level: "warning", widget, message } : { level: "warning", message });

  if (!layout || typeof layout !== "object" || !layout.widgets) {
    err("Not a layout (it needs version, name, root and widgets).");
    return issues;
  }
  if (layout.version !== 1) err(`Unknown layout version ${String(layout.version)} (expected 1).`);
  if (!isIdentifier(layout.name)) err(`The layout name "${layout.name}" must be a Lua identifier (it names the generated file and table).`);
  if (layout.handlers !== undefined && !isIdentifier(layout.handlers)) err(`The handlers table name "${layout.handlers}" must be a Lua identifier.`);
  const root = layout.widgets[layout.root];
  if (!root) {
    err(`The root "${layout.root}" isn't among the widgets.`);
    return issues;
  }
  if (root.parent) err("The root can't have a parent.", root.id);
  if (isRegion(root.type)) err("The root must be a frame (Window or Frame), not a Text or Texture.", root.id);
  if (root.type === "ResizeGrip" || root.type === "GameTab") err(`A ${root.type} can't be the root: it goes on a frame.`, root.id);

  const globals = new Map<string, string>();
  const reached = new Set<string>();
  const walk = (id: string, depth: number) => {
    if (reached.has(id) || depth > 1000) return;
    reached.add(id);
    for (const c of layout.widgets[id]?.children ?? []) walk(c, depth + 1);
  };
  walk(layout.root, 0);

  for (const [key, w] of Object.entries(layout.widgets)) {
    if (w.id !== key) err(`The widget stored as "${key}" says its id is "${w.id}".`, key);
    if (!isIdentifier(key)) err(`The id "${key}" must be a Lua identifier (letters, digits, _; not a keyword).`, key);
    if ((key === "SetState" || key === "GetState") && (layout.states ?? []).length) err(`The id "${key}" is taken by f:${key} (the layout has states).`, key);
    const spec = CATALOG[w.type];
    if (!spec) {
      err(`Unknown widget type "${w.type}".`, key);
      continue;
    }
    if (key !== layout.root) {
      if (!w.parent) err("Only the root may have no parent.", key);
      else if (!layout.widgets[w.parent]) err(`Its parent "${w.parent}" doesn't exist.`, key);
      else if (!layout.widgets[w.parent].children.includes(key)) err(`Its parent "${w.parent}" doesn't list it among its children.`, key);
      if (!reached.has(key)) err("It isn't in the tree under the root.", key);
    }
    for (const c of w.children ?? []) {
      if (!layout.widgets[c]) err(`Its child "${c}" doesn't exist.`, key);
      else if (layout.widgets[c].parent !== key) err(`Its child "${c}" names another parent.`, key);
    }
    if (w.children?.length && !spec.canHaveChildren) err(`A ${w.type} can't hold widgets.`, key);
    if (new Set(w.children ?? []).size !== (w.children ?? []).length) err("A child is listed twice.", key);

    if (w.globalName !== undefined) {
      if (!isIdentifier(w.globalName)) err(`The global name "${w.globalName}" must be a Lua identifier.`, key);
      else if (globals.has(w.globalName)) err(`The global name "${w.globalName}" is also "${globals.get(w.globalName)}"'s.`, key);
      else globals.set(w.globalName, key);
    }

    // anchors
    const seenPoints = new Set<string>();
    for (const a of w.anchors ?? []) {
      if (!POINTS.includes(a.point)) err(`Anchor point "${a.point}" isn't one of ${POINTS.join(", ")}.`, key);
      if (a.relativePoint !== undefined && !POINTS.includes(a.relativePoint)) err(`Relative point "${a.relativePoint}" isn't a point.`, key);
      if (a.relativeTo === key) err("It's anchored to itself.", key);
      if (seenPoints.has(a.point)) warn(`The point ${a.point} is anchored twice; only the last counts.`, key);
      if (a.region !== undefined) {
        const tid = a.relativeTo === "UIParent" ? null : anchorTarget(w, a.relativeTo, layout);
        const t = tid ? layout.widgets[tid] : undefined;
        if (!t || t.type !== "GameFrame") err(`The region "${a.region}" only works on an anchor to a GameFrame.`, key);
        else {
          const names = gameInfo(t).spec?.regions.map((r) => r.name) ?? [];
          if (!names.includes(a.region))
            err(`${gameInfo(t).name} has no region "${a.region}"${names.length ? `; it has ${names.join(", ")}` : " (the catalog knows none for it)"}.`, key);
        }
      }
      seenPoints.add(a.point);
    }
    if (key === layout.root && (w.anchors ?? []).some((a) => a.relativeTo && !["$parent", "UIParent"].includes(a.relativeTo)))
      warn("The root is anchored to one of its own widgets.", key);

    // size
    if (w.size) {
      for (const side of ["w", "h"] as const) {
        const v = w.size[side];
        if (v !== undefined && !(typeof v === "number" && Number.isFinite(v) && v >= 0)) err(`Its size ${side} must be a number, 0 or more.`, key);
      }
    }

    // properties
    for (const [name, v] of Object.entries(w.props ?? {})) {
      const ps = spec.props.find((p) => p.name === name);
      if (!ps) {
        warn(`${w.type} has no property "${name}" (it's ignored).`, key);
        continue;
      }
      const want = checkPropType(ps, v);
      if (want) err(`Property ${name} must be ${want}.`, key);
      else if (ps.type === "font" && !isKnownFont(v))
        warn(`The designer doesn't know the font ${String(v)}; it's drawn as its name suggests (size and colour) and used as it is in the game. Known: ${Object.keys(FONTS).join(", ")}.`, key);
    }

    // scripts
    for (const [s, b] of Object.entries(w.scripts ?? {})) {
      if (!spec.scripts.includes(s as ScriptName)) err(`A ${w.type} has no script ${s}. It has: ${spec.scripts.join(", ") || "none"}.`, key);
      if (!b || !isIdentifier(b.handler)) err(`The handler for ${s} must be a Lua identifier.`, key);
    }

    // type-specific
    if (w.type === "Tabs") {
      const tabs = (w.props.tabs as string[] | undefined) ?? (spec.props.find((p) => p.name === "tabs")!.default as string[]);
      const pages = (w.children ?? []).filter((c) => layout.widgets[c]?.type === "Frame");
      if (Array.isArray(tabs) && pages.length !== tabs.length)
        warn(`It has ${tabs.length} tab${tabs.length === 1 ? "" : "s"} but ${pages.length} page${pages.length === 1 ? "" : "s"} (child Frames); each tab needs one.`, key);
      const other = (w.children ?? []).filter((c) => layout.widgets[c] && layout.widgets[c].type !== "Frame");
      if (other.length) warn(`Only child Frames are pages; ${other.join(", ")} show${other.length === 1 ? "s" : ""} on every tab.`, key);
      const sel = w.props.selected;
      if (typeof sel === "number" && Array.isArray(tabs) && (sel < 1 || sel > tabs.length)) warn(`selected is ${sel}, but the tabs go from 1 to ${tabs.length}.`, key);
    }
    if (w.type === "GameFrame") {
      const info = gameInfo(w);
      if (!isIdentifier(info.name)) err(`frame must be a game frame's global name (a Lua identifier), like AuctionHouseFrame.`, key);
      else if (!info.spec && !w.size)
        warn(`${info.name} isn't in the game-frame catalog (game_frames lists it); give it its size so the picture matches the game.`, key);
      if (w.parent && gameFrameOf(layout, w.parent)) err("A GameFrame can't be inside another GameFrame.", key);
      if (w.globalName !== undefined) warn("A GameFrame isn't created, so its global name is ignored (frame names the game's frame).", key);
      const tabs = (w.children ?? []).filter((c) => layout.widgets[c]?.type === "GameTab");
      const chosen = tabs.filter((c) => layout.widgets[c].props.selected === true);
      if (chosen.length > 1) warn(`Several GameTabs are drawn as chosen (${chosen.join(", ")}); only the first is.`, key);
    }
    if (w.type === "GameTab") {
      const p = w.parent ? layout.widgets[w.parent] : undefined;
      if (!p || p.type !== "GameFrame") err("A GameTab goes directly on a GameFrame (it joins that game window's tabs).", key);
      else {
        const info = gameInfo(p);
        if (!tabSystemTakesTabs(info.tabSystem))
          err(
            info.tabSystem === "tabSystem"
              ? `${info.name} switches its tabs with the newer TabSystem, which a GameTab can't join yet.`
              : `${info.name} has no tab row a GameTab can join (its tabSystem is ${info.tabSystem}).`,
            key,
          );
      }
      if ((w.anchors ?? []).length) warn("A GameTab sits in the tab row after the game's tabs; its anchors are ignored.", key);
      const other = (w.children ?? []).filter((c) => layout.widgets[c] && layout.widgets[c].type !== "Frame");
      if (other.length) warn(`A GameTab's page is its child Frames; put ${other.join(", ")} in a Frame.`, key);
    }
    if (w.type === "ResizeGrip") {
      const p = w.parent ? layout.widgets[w.parent] : undefined;
      if (!p || !["Window", "Frame", "GameFrame"].includes(p.type)) err("A ResizeGrip resizes its parent: put it in a Window, a Frame or a GameFrame.", key);
      else {
        if (p.type === "Window" && p.props.resizable === true) warn("Its Window is resizable and has a grip of its own already.", p.id);
        const grips = p.children.filter((c) => layout.widgets[c]?.type === "ResizeGrip");
        if (grips.length > 1 && grips[0] !== key) warn(`${p.id} has more than one ResizeGrip.`, key);
      }
      const sv = w.props.savedVariable;
      if (typeof sv === "string" && sv !== "" && !isIdentifier(sv)) err("savedVariable must be a Lua identifier (the SavedVariables table's global name).", key);
      if (typeof sv === "string" && sv !== "" && w.props.remember !== true) warn("savedVariable is set but remember is off: the size isn't kept.", key);
      const nums = ["minW", "minH", "maxW", "maxH"].map((k) => Number(w.props[k] ?? 0));
      if (nums[2] > 0 && nums[0] > nums[2]) err("minW is above maxW.", key);
      if (nums[3] > 0 && nums[1] > nums[3]) err("minH is above maxH.", key);
    }
    if (w.type === "Table") {
      const cols = Array.isArray(w.props.columns) ? (w.props.columns as { key?: string; width?: number }[]) : null;
      if (cols && cols.length === 0) warn("It has no columns.", key);
      const sc = w.props.sortColumn;
      if (typeof sc === "string" && sc !== "" && cols && !cols.some((c) => c && c.key === sc)) warn(`sortColumn "${sc}" isn't one of its column keys.`, key);
      if (w.props.fit === "first" && cols && cols.length) {
        const first = cols[0] as { width?: number; minWidth?: number };
        if (!(Number(first.width) > 0) && !(Number(first.minWidth) > 0)) warn("With fit first, the first column needs a width or a minWidth (what it gives up width down to).", key);
        const noWidth = cols.slice(1).filter((c) => c && !(Number(c.width) > 0) && !(Number((c as { minWidth?: number }).minWidth) > 0));
        if (noWidth.length) warn(`With fit first, every column but the first needs a width (${noWidth.map((c) => c.key).join(", ")} has none).`, key);
      }
      for (const k of ["rowHeight", "headerHeight"]) {
        const n = w.props[k];
        if (typeof n === "number" && (n < 0 || (k === "rowHeight" && n < 4))) err(`${k} must be ${k === "rowHeight" ? "4" : "0"} or more.`, key);
      }
    }
    if (w.type === "ItemGrid") {
      const size = w.props.slotSize, sp = w.props.spacing;
      if (size !== undefined && !(typeof size === "number" && size >= 8)) err("slotSize must be a number, 8 or more.", key);
      if (sp !== undefined && !(typeof sp === "number" && sp >= 0)) err("spacing must be a number, 0 or more.", key);
      const se = w.props.sampleEmpty;
      if (se !== undefined && !(typeof se === "number" && se >= 0)) err("sampleEmpty must be a number, 0 or more.", key);
    }
    if (w.type === "ItemGrid" || w.type === "ItemSlot") {
      const t = w.props.emptyTexture;
      if (t !== undefined && typeof t !== "string" && typeof t !== "number") err("emptyTexture must be a texture path or a file id.", key);
    }
    if (w.type === "ItemSlot" && w.props.arrow !== true && typeof w.props.arrowText === "string" && w.props.arrowText !== "") {
      warn("arrowText shows only with arrow on.", key);
    }
    if (w.type === "Custom") {
      const b = w.props.builder;
      if (typeof b === "string" && b !== "" && !isIdentifier(b)) err("builder must be a handler's name (a Lua identifier).", key);
      if (!b) warn("It has no builder: the frame stays empty in the game until the addon draws into f." + key + ".", key);
    }
    if (w.type === "Slider" || w.type === "StatusBar") {
      const lo = (w.props.min as number) ?? 0, hi = (w.props.max as number) ?? 100;
      if (typeof lo === "number" && typeof hi === "number" && lo > hi) err("min is above max.", key);
    }
  }

  // states
  if (layout.states !== undefined) {
    if (!Array.isArray(layout.states)) err("states must be a list of { name, show?, hide?, props? }.");
    else {
      const names = new Set<string>();
      for (const st of layout.states) {
        if (!st || typeof st.name !== "string" || st.name === "") {
          err("Every state needs a name.");
          continue;
        }
        const at = `State "${st.name}"`;
        if (names.has(st.name)) err(`${at} is there twice.`);
        names.add(st.name);
        for (const k of ["show", "hide"] as const) {
          const list = st[k];
          if (list === undefined) continue;
          if (!Array.isArray(list) || !list.every((x) => typeof x === "string")) {
            err(`${at}: ${k} must be a list of widget ids.`);
            continue;
          }
          for (const id of list) if (!layout.widgets[id]) err(`${at} ${k}s "${id}", which doesn't exist.`);
          if (list.includes(layout.root)) warn(`${at} ${k}s the root; show and hide the window itself in your code.`);
        }
        for (const id of st.show ?? []) if ((st.hide ?? []).includes(id)) warn(`${at} both shows and hides "${id}" (it's hidden).`);
        if (st.props !== undefined) {
          if (!st.props || typeof st.props !== "object") err(`${at}: props must be { widgetId: { prop: value } }.`);
          else
            for (const [id, over] of Object.entries(st.props)) {
              const w = layout.widgets[id];
              if (!w) {
                err(`${at} sets props of "${id}", which doesn't exist.`);
                continue;
              }
              for (const [name, v] of Object.entries(over ?? {})) {
                const ps = CATALOG[w.type]?.props.find((p) => p.name === name);
                if (!ps) warn(`${at}: a ${w.type} has no property ${name}.`, id);
                else if (!STATE_PROPS.includes(name)) warn(`${at}: f:SetState changes only ${STATE_PROPS.join(", ")}; ${name} is only drawn.`, id);
                else if (checkPropType(ps, v)) err(`${at}: ${name} must be ${checkPropType(ps, v)}.`, id);
              }
            }
        }
      }
    }
  }
  if (layout.startState !== undefined && !(layout.states ?? []).some((s) => s && s.name === layout.startState))
    err(`startState "${layout.startState}" isn't one of the states.`);

  // anchors to unknown widgets, and cycles
  const { cycles, unknown } = computeRectsDetailed(layout);
  for (const [from, to] of unknown) err(`It's anchored to "${to}", which doesn't exist.`, from);
  const seenCycles = new Set<string>();
  for (const c of cycles) {
    const sig = [...c].sort().join(",");
    if (seenCycles.has(sig)) continue;
    seenCycles.add(sig);
    err(`Anchor cycle: ${[...c, c[0]].join(" -> ")}. Anchor one of them to something outside the cycle.`, c[0]);
  }

  // the additions to two game frames are built at different times: they can't hang on each other
  for (const w of Object.values(layout.widgets)) {
    if (!CATALOG[w.type]) continue;
    const g = gameFrameOf(layout, w.id);
    for (const a of w.anchors ?? []) {
      if (a.relativeTo === "UIParent") continue;
      const tid = anchorTarget(w, a.relativeTo, layout);
      if (!tid || !layout.widgets[tid]) continue;
      const tg = gameFrameOf(layout, tid);
      if (g && tg && g !== tg)
        err(`It's on ${gameInfo(layout.widgets[g]).name} but anchored to "${tid}" on ${gameInfo(layout.widgets[tg]).name}; the two are built at different times. Anchor it to something on its own game frame.`, w.id);
    }
  }
  return issues;
}
