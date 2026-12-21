// Checks a layout: errors (it can't be generated or drawn right) and
// warnings (it works, but probably not as meant). Messages are short and
// say what to change, so a model working through MCP can act on them.

import type { Issue, Layout, PropSpec, ScriptName } from "./types.js";
import { CATALOG, isRegion } from "./catalog.js";
import { FONTS } from "./font.js";
import { POINTS, isIdentifier } from "./model.js";
import { computeRectsDetailed } from "./rects.js";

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
      return typeof v === "string" && v in FONTS ? null : `one of ${Object.keys(FONTS).join(", ")}`;
    case "stringList":
      return Array.isArray(v) && v.every((x) => typeof x === "string") ? null : "a list of texts";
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
    if (w.type === "Slider" || w.type === "StatusBar") {
      const lo = (w.props.min as number) ?? 0, hi = (w.props.max as number) ?? 100;
      if (typeof lo === "number" && typeof hi === "number" && lo > hi) err("min is above max.", key);
    }
  }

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
  return issues;
}
