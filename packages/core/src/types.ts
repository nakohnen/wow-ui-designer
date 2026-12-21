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
  /**
   * Only when relativeTo is a GameFrame: one of its named regions (its tab
   * row, its last tab, its content area, its close button; the game-frame
   * catalog lists them). The anchor hangs on that region instead of the
   * whole frame.
   */
  region?: string;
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
  | "Dropdown"     // a dropdown menu
  // changing the game's own windows:
  | "GameFrame"    // a stand-in for an existing game window (AuctionHouseFrame, ...): not created, its children are added to it
  | "ResizeGrip"   // the resize triangle: makes its parent (an own frame or a game frame) resizable
  | "GameTab"      // a tab added after a game frame's own tabs; its child Frames are its panel
  // lists and addon-drawn parts:
  | "Table"        // a list with column headings (sortable), a fixed row pool and a scroll bar beside the rows
  | "Money"        // a FontString showing copper as gold, silver and copper (coin colours or coin icons)
  | "Custom"       // a plain frame the addon draws into (a graph, run-time buttons): the editor draws a placeholder
  // items as the game's bags and character window show them:
  | "ItemSlot"     // one item button: an empty-slot texture, the item's icon, a quality border, a stack count
  | "ItemGrid";    // a bag: a grid of ItemSlots (columns from its width) that scrolls by rows

/** Script names a widget can react to; which ones each type allows is in the catalog. */
export type ScriptName =
  | "OnClick" | "OnEnter" | "OnLeave" | "OnShow" | "OnHide"
  | "OnMouseDown" | "OnMouseUp" | "OnMouseWheel" | "OnDragStart" | "OnDragStop"
  | "OnTextChanged" | "OnEnterPressed" | "OnEscapePressed" | "OnEditFocusGained" | "OnEditFocusLost"
  | "OnValueChanged" | "OnUpdate" | "OnSizeChanged" | "OnReceiveDrag"
  // generated helpers, not game scripts:
  | "OnTabSelected"   // Tabs: (self, index, panel)
  | "OnRowClick"      // ScrollList, Table: (self, row, data, index, button)
  | "OnRowUpdate"     // ScrollList, Table: (self, row, data, index), fill a row from data
  | "OnRowEnter"      // Table: (self, row, data, index), the mouse is over a row (a tooltip); leaving hides GameTooltip
  | "OnSortChanged"   // Table: (self, column, descending), a heading was clicked
  | "OnSlotUpdate"    // ItemGrid: (self, slot, data, index), fill a slot further from data
  | "OnSlotClick"     // ItemGrid: (self, slot, data, index, button), an item's slot was clicked
  | "OnSlotEnter"     // ItemGrid: (self, slot, data, index), the mouse is over an item (a tooltip); leaving hides GameTooltip
  | "OnSlotDragStart" // ItemGrid: (self, slot, data, index, button), an item's slot is dragged
  | "OnSlotDragStop"  // ItemGrid: (self, slot, data, index), the mouse let go of a dragged slot
  | "OnSelect"        // Dropdown: (self, value, text)
  | "OnResized"       // ResizeGrip: (self, width, height), after a drag ends
  | "OnAttached";     // GameFrame: (self), once the additions to the game frame are built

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

/**
 * A named state of a layout: which widgets show (the AH Broadcast link
 * window's "nothing linked", "key sent", "key asked"), and props that differ.
 * A widget named in any state's `show` is shown only in the states that name
 * it (so states are mutually exclusive groups); `hide` hides widgets that
 * otherwise show; `props` overrides props (text, title, disabled, checked,
 * selected, money, hidden) while the state is on.
 */
export interface LayoutState {
  name: string;
  show?: string[];
  hide?: string[];
  props?: Record<string, Record<string, unknown>>;
  note?: string;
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
  /** Named states (f:SetState(name) in the generated Lua; drawn with RenderOptions.state). */
  states?: LayoutState[];
  /** The state Create starts in; none: the widgets' own props. */
  startState?: string;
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
  | { op: "setLayout"; set: Partial<Pick<Layout, "name" | "addon" | "handlers" | "screen" | "states" | "startState">> };

export interface PropSpec {
  name: string;
  type: "string" | "number" | "boolean" | "color" | "enum" | "font" | "stringList" | "texture" | "columns" | "rows";
  default?: unknown;
  options?: string[];      // for enum and font
  description: string;
}

/** What a Table column shows: plain text, an icon, copper as money, or an item (icon and quality-coloured name). */
export type ColumnKind = "text" | "icon" | "money" | "item";

/** One column of a Table (its columns prop). */
export interface TableColumn {
  /** The key of the column's value in each row's data (data.cells[key], else data[key]), a Lua identifier. */
  key: string;
  /** The heading; empty: none. */
  title?: string;
  /** The width; 0 or absent: shares what the fixed columns leave. */
  width?: number;
  justify?: "LEFT" | "CENTER" | "RIGHT";
  /** Default "text". */
  kind?: ColumnKind;
  /** With the Table's fit "first": the narrowest it gets before every column shrinks (default: half its width). */
  minWidth?: number;
  /** Its heading sorts the rows (default true when the Table is sortable). */
  sortable?: boolean;
  /** Values drawn in the editor's sample rows, one per row; absent: made up from the kind. */
  sample?: string[];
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
  /** Design aids (default true): the faint dashed outline of frames without a backdrop, and hidden widgets drawn faint. False: as in the game, hidden widgets aren't drawn. */
  guides?: boolean;
  /** Draw the layout in this state (Layout.states). */
  state?: string;
}

export interface GeneratedLua {
  /** `<name>.lua`: always regenerated, never edited by hand. */
  layoutFile: { path: string; text: string };
  /** `<name>Handlers.lua`: stubs for every bound handler; written only when missing, or merged (new stubs appended). */
  handlersFile: { path: string; text: string };
  /** TOC lines to add (in order). */
  tocLines: string[];
}

/**
 * A named part of a game frame that widgets may anchor to (Anchor.region).
 * It's placed like a widget, by anchors on the frame (relativeTo ignored;
 * offsets x right, y UP) and a size where the anchors don't set one.
 * `key`: the game's own object for it, as a path under the frame
 * ("CloseButton"; "Tabs.#last" is the last of its tabs): the generated code
 * hangs the region on that object when it's there, else on the anchors.
 */
export interface GameRegion {
  name: string;
  description: string;
  anchors: Anchor[];
  size?: { w?: number; h?: number };
  key?: string;
}

/** How a game frame switches its own tabs, which decides how a GameTab joins them. */
export type GameTabSystem =
  | "displayMode"     // AuctionHouseFrame: SetDisplayMode, its .Tabs; added tabs go after them (LibAHTab when it's there)
  | "panelTemplates"  // PanelTemplates_SetNumTabs / PanelTemplates_SetTab, tabs named <Frame>Tab<i> (and .Tabs)
  | "tabSystem"       // the newer TabSystem mixin (PlayerSpellsFrame, ProfessionsFrame): GameTab not supported yet
  | "none";           // no tabs of its own

/** An entry of the game-frame catalog (GAME_FRAMES in the core, game_frames over MCP). */
export interface GameFrameSpec {
  /** The frame's global name. */
  name: string;
  /** What it is, in a few words. */
  description: string;
  /** The Blizzard addon that makes it, loaded later on demand; absent: always there. */
  addon?: string;
  /** Its usual size on this client (a look-alike guess when `uncertain` says so). */
  size: { w: number; h: number };
  /** The title its title bar shows. */
  title: string;
  /** Where the game usually puts it (for the picture only; the generated code never moves it). */
  position: Anchor;
  /** Whether it has a round portrait at its top left (drawn plainly). */
  portrait: boolean;
  tabSystem: GameTabSystem;
  /** The game's own tabs, left to right (drawn under the frame). */
  tabs: string[];
  /** The template its tabs are made from (an added tab uses it too). */
  tabTemplate?: string;
  /** Pixels between two tabs (LibAHTab: 3). */
  tabGap: number;
  /** The regions widgets may anchor to; "content" is where an added tab's panel goes. */
  regions: GameRegion[];
  /** What isn't sure about it on this client (WoW Forever 1.60.1); only the game can tell. */
  uncertain?: string;
}
