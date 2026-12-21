// The layout model shared by the core, the editor and the server (MCP).
// A layout is plain JSON: it's what gets saved, what the editor edits, what
// the MCP tools change, and what the Lua generator reads. Change it only
// together with docs/CONTRACT.md.

export type Point =
  | "TOPLEFT" | "TOP" | "TOPRIGHT"
  | "LEFT" | "CENTER" | "RIGHT"
  | "BOTTOMLEFT" | "BOTTOM" | "BOTTOMRIGHT";

/** Like WoW's SetPoint(point, relativeTo, relativePoint, x, y). */
export interface Anchor {
  point: Point;
  /** A widget id, or "$parent" (the default). */
  relativeTo?: string;
  /** Defaults to `point`. */
  relativePoint?: Point;
  /** WoW offsets: x to the right, y UP (as in the game). */
  x?: number;
  y?: number;
}

export type WidgetType =
  | "Window"       // a movable frame with a title bar and close button (BasicFrameTemplateWithInset)
  | "Frame"        // a plain container, optionally with a backdrop
  | "Button"       // UIPanelButtonTemplate
  | "CheckButton"  // UICheckButtonTemplate, with a label
  | "EditBox"      // InputBoxTemplate (single line) or a multi-line box
  | "Text"         // a FontString
  | "Texture"      // a texture or a solid colour
  | "ScrollList"   // a list of rows that scrolls (fixed row pool, generated scrolling code)
  | "Slider"       // a horizontal or vertical slider
  | "StatusBar"    // a progress bar
  | "Tabs"         // tab buttons under/over a window; each tab shows one child panel
  | "Dropdown";    // a dropdown menu

/** Script names a widget can react to; which ones each type allows is in the catalog. */
export type ScriptName =
  | "OnClick" | "OnEnter" | "OnLeave" | "OnShow" | "OnHide"
  | "OnMouseDown" | "OnMouseUp" | "OnMouseWheel" | "OnDragStart" | "OnDragStop"
  | "OnTextChanged" | "OnEnterPressed" | "OnEscapePressed" | "OnEditFocusGained" | "OnEditFocusLost"
  | "OnValueChanged" | "OnUpdate" | "OnSizeChanged"
  // generated helpers, not game scripts:
  | "OnTabSelected"   // Tabs: (self, index, panel)
  | "OnRowClick"      // ScrollList: (self, row, data, index)
  | "OnRowUpdate"     // ScrollList: (self, row, data, index), fill a row from data
  | "OnSelect";       // Dropdown: (self, value, text)

export interface ScriptBinding {
  /** The handler function's name in the handlers table, a Lua identifier. */
  handler: string;
  /** Optional comment put above the generated stub. */
  note?: string;
}

export interface Widget {
  /** Unique in the layout, a Lua identifier: it names the frame in the returned table. */
  id: string;
  type: WidgetType;
  /** Absent only on the root. */
  parent?: string;
  /** Children in drawing order (later ones on top at the same level). */
  children: string[];
  /** A global frame name, when the addon wants one (else the frame has none). */
  globalName?: string;
  /** Empty: centred on the parent. Two anchors may define the size on their own. */
  anchors: Anchor[];
  /** SetSize; a missing side comes from the anchors or the type's default. */
  size?: { w?: number; h?: number };
  /** Per-type properties: their names, types and defaults are in the catalog. */
  props: Record<string, unknown>;
  /** Scripts this widget reacts to. */
  scripts: Partial<Record<ScriptName, ScriptBinding>>;
  /** Not drawn in the editor's canvas (still generated). */
  editorHidden?: boolean;
}

export interface Layout {
  version: 1;
  /** A Lua identifier; the generated file is `<name>.lua`. */
  name: string;
  /** The addon's folder name, for comments and paths only. */
  addon?: string;
  /** The handlers table's name in the addon namespace, default `<name>Handlers`. */
  handlers?: string;
  root: string;
  widgets: Record<string, Widget>;
  /** The size of the simulated screen (UIParent) in the editor and pictures. */
  screen?: { w: number; h: number };
}

/** An absolute rectangle on the simulated screen, origin at the top left, y down. */
export interface Rect { x: number; y: number; w: number; h: number }

export interface Issue {
  level: "error" | "warning";
  widget?: string;
  message: string;
}

/** Changes to a layout: the editor and the MCP tools both go through these. */
export type Op =
  | { op: "add"; widget: Omit<Widget, "children"> & { children?: string[] }; index?: number }
  | { op: "update"; id: string; set: Partial<Omit<Widget, "id" | "children" | "parent">> }
  | { op: "setProps"; id: string; props: Record<string, unknown> }       // merged; null removes a prop
  | { op: "setScript"; id: string; script: ScriptName; binding: ScriptBinding | null }
  | { op: "remove"; id: string }                                           // with its descendants
  | { op: "reparent"; id: string; parent: string; index?: number }
  | { op: "reorder"; id: string; index: number }
  | { op: "rename"; id: string; to: string }                               // fixes every reference
  | { op: "setLayout"; set: Partial<Pick<Layout, "name" | "addon" | "handlers" | "screen">> };

export interface PropSpec {
  name: string;
  type: "string" | "number" | "boolean" | "color" | "enum" | "font" | "stringList" | "texture";
  default?: unknown;
  options?: string[];      // for enum and font
  description: string;
}

export interface WidgetSpec {
  type: WidgetType;
  description: string;
  defaultSize: { w: number; h: number };
  canHaveChildren: boolean;
  props: PropSpec[];
  scripts: ScriptName[];
}

export interface RenderOptions {
  /** Pixels per WoW unit in the picture (default 1). */
  scale?: number;
  /** Draw each widget's id over it. */
  showIds?: boolean;
  /** Outline these widgets. */
  highlight?: string[];
  /** Draw only this widget and its descendants, cropped to it. */
  only?: string;
  /** The screen behind the layout: "dark" (default), "checker" or "none". */
  background?: "dark" | "checker" | "none";
}

export interface GeneratedLua {
  /** `<name>.lua`: always regenerated, never edited by hand. */
  layoutFile: { path: string; text: string };
  /** `<name>Handlers.lua`: stubs for every bound handler; written only when missing, or merged (new stubs appended). */
  handlersFile: { path: string; text: string };
  /** TOC lines to add (in order). */
  tocLines: string[];
}
