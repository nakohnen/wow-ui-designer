// The widget catalog: what each widget type is, its default size, whether it
// holds other widgets, its properties (with defaults) and the scripts it
// can bind. The editor builds its property panel from it, the MCP server
// hands it to the model, and the drawing and the Lua generator read the
// defaults from it.

import type { PropSpec, ScriptName, WidgetSpec, WidgetType } from "./types.js";
import { FONT_NAMES } from "./font.js";

export const STRATA = ["", "BACKGROUND", "LOW", "MEDIUM", "HIGH", "DIALOG", "FULLSCREEN", "FULLSCREEN_DIALOG", "TOOLTIP"];
export const JUSTIFY_H = ["LEFT", "CENTER", "RIGHT"];
export const JUSTIFY_V = ["TOP", "MIDDLE", "BOTTOM"];
export const LAYERS = ["BACKGROUND", "BORDER", "ARTWORK", "OVERLAY"];
export const BACKDROPS = ["none", "dark", "inset", "tooltip"];

/** The game template each type is made from (none: a plain frame). */
export const TEMPLATES: Partial<Record<WidgetType, string>> = {
  Window: "BasicFrameTemplateWithInset",
  Button: "UIPanelButtonTemplate",
  CheckButton: "UICheckButtonTemplate",
  EditBox: "InputBoxTemplate",
};
/** Other templates the generated code uses. */
export const TAB_TEMPLATE = "PanelTopTabButtonTemplate";
export const SCROLL_TEMPLATE = "UIPanelScrollFrameTemplate";
export const BACKDROP_TEMPLATE = "BackdropTemplate";

/** The height of a Tabs widget's row of tab buttons; its pages sit under it. */
export const TAB_ROW_HEIGHT = 24;
/** The width of a ScrollList's scroll bar. */
export const SCROLLBAR_WIDTH = 10;

const p = (name: string, type: PropSpec["type"], def: unknown, description: string, options?: string[]): PropSpec =>
  options ? { name, type, default: def, options, description } : { name, type, default: def, description };

// properties every frame has
const frameCommon: PropSpec[] = [
  p("hidden", "boolean", false, "Starts hidden (Hide() after it's made). The editor draws it faint."),
  p("strata", "enum", "", "The frame strata; empty: the parent's.", STRATA),
  p("alpha", "number", 1, "Opacity, 0 to 1."),
];
const tooltip = p("tooltip", "string", "", "A tooltip shown on mouse-over (GameTooltip); empty: none.");
const mouseScripts: ScriptName[] = ["OnEnter", "OnLeave", "OnMouseDown", "OnMouseUp"];
const showScripts: ScriptName[] = ["OnShow", "OnHide"];

const fontProp = (def: string) => p("font", "font", def, "The game's font object (size and colour).", FONT_NAMES);

export const CATALOG: Record<WidgetType, WidgetSpec> = {
  Window: {
    type: "Window",
    description:
      "A window with a title bar, a close button and an inset (BasicFrameTemplateWithInset). Moves by dragging its title, resizes with a grip, closes with Escape.",
    defaultSize: { w: 400, h: 300 },
    canHaveChildren: true,
    props: [
      p("title", "string", "Window", "The text in the title bar."),
      p("movable", "boolean", true, "Drag the title bar to move it."),
      p("resizable", "boolean", false, "A grip at the bottom right resizes it, between the min and max sizes."),
      p("minW", "number", 200, "Smallest width when resizable."),
      p("minH", "number", 150, "Smallest height when resizable."),
      p("maxW", "number", 0, "Largest width when resizable; 0: the screen's."),
      p("maxH", "number", 0, "Largest height when resizable; 0: the screen's."),
      p("escapeCloses", "boolean", true, "Escape closes it (through UISpecialFrames; it gets a global name if it has none)."),
      p("closeButton", "boolean", true, "Shows the close button at the top right."),
      p("clamped", "boolean", true, "Kept on the screen when moved."),
      ...frameCommon,
    ],
    scripts: [...showScripts, "OnSizeChanged", "OnDragStop", "OnUpdate", ...mouseScripts],
  },
  Frame: {
    type: "Frame",
    description:
      "A plain container, optionally with a backdrop. A Tabs widget's pages are its child Frames, in order; a page without anchors fills the area under the tab row.",
    defaultSize: { w: 200, h: 150 },
    canHaveChildren: true,
    props: [
      p("backdrop", "enum", "none", "none, dark (a dark panel with a thin gold-brown edge), inset (darker, grey edge) or tooltip (the tooltip's backdrop, BackdropTemplate).", BACKDROPS),
      p("mouse", "boolean", false, "Takes mouse clicks (EnableMouse), so it blocks clicks to what's behind it."),
      p("movable", "boolean", false, "Drag it to move it."),
      tooltip,
      ...frameCommon,
    ],
    scripts: [...showScripts, "OnSizeChanged", "OnUpdate", ...mouseScripts, "OnMouseWheel", "OnDragStart", "OnDragStop"],
  },
  Button: {
    type: "Button",
    description: "A red panel button with gold text (UIPanelButtonTemplate).",
    defaultSize: { w: 100, h: 22 },
    canHaveChildren: false,
    props: [
      p("text", "string", "Button", "The button's text."),
      p("disabled", "boolean", false, "Starts disabled (grey, can't be clicked)."),
      tooltip,
      ...frameCommon,
    ],
    scripts: ["OnClick", ...mouseScripts, ...showScripts],
  },
  CheckButton: {
    type: "CheckButton",
    description: "A check box with a label at its right (UICheckButtonTemplate). Its size is the box's; the label hangs out to the right.",
    defaultSize: { w: 24, h: 24 },
    canHaveChildren: false,
    props: [
      p("text", "string", "Check box", "The label."),
      fontProp("GameFontHighlight"),
      p("checked", "boolean", false, "Starts checked."),
      p("disabled", "boolean", false, "Starts disabled."),
      tooltip,
      ...frameCommon,
    ],
    scripts: ["OnClick", ...mouseScripts, ...showScripts],
  },
  EditBox: {
    type: "EditBox",
    description:
      "A box to type in: one line (InputBoxTemplate), or several lines in a scrolling box (multiLine). Enter and Escape take the focus away.",
    defaultSize: { w: 160, h: 20 },
    canHaveChildren: false,
    props: [
      p("text", "string", "", "The text it starts with."),
      p("multiLine", "boolean", false, "Several lines, with a scroll bar."),
      p("maxLetters", "number", 0, "The most letters it takes; 0: no limit."),
      p("numeric", "boolean", false, "Takes digits only."),
      p("autoFocus", "boolean", false, "Takes the keyboard when shown."),
      fontProp("ChatFontNormal"),
      tooltip,
      ...frameCommon,
    ],
    scripts: ["OnTextChanged", "OnEnterPressed", "OnEscapePressed", "OnEditFocusGained", "OnEditFocusLost", "OnEnter", "OnLeave", ...showScripts],
  },
  Text: {
    type: "Text",
    description:
      "A line of text (a FontString). Without a width it takes its text's width; with a width it wraps (or cuts with ...).",
    defaultSize: { w: 0, h: 0 },
    canHaveChildren: false,
    props: [
      p("text", "string", "Text", "The text. |cffRRGGBB...|r colour codes work in the game; the editor draws them plain."),
      fontProp("GameFontNormal"),
      p("justifyH", "enum", "LEFT", "Horizontal alignment.", JUSTIFY_H),
      p("justifyV", "enum", "MIDDLE", "Vertical alignment (when it has a height).", JUSTIFY_V),
      p("color", "color", "", "A colour over the font's (#rrggbb); empty: the font's."),
      p("wordWrap", "boolean", true, "Wraps onto more lines when it has a width; off: one line, cut with ...."),
      p("layer", "enum", "OVERLAY", "The draw layer.", LAYERS),
      p("hidden", "boolean", false, "Starts hidden."),
      p("alpha", "number", 1, "Opacity, 0 to 1."),
    ],
    scripts: [],
  },
  Texture: {
    type: "Texture",
    description: "A picture (a texture file) or a solid colour.",
    defaultSize: { w: 64, h: 64 },
    canHaveChildren: false,
    props: [
      p("texture", "texture", "", "A texture path (Interface\\Icons\\...) or a file ID; empty: a solid colour."),
      p("color", "color", "#ffffff40", "The solid colour (#rrggbb or #rrggbbaa), or the tint over a texture."),
      p("layer", "enum", "ARTWORK", "The draw layer.", LAYERS),
      p("hidden", "boolean", false, "Starts hidden."),
      p("alpha", "number", 1, "Opacity, 0 to 1."),
    ],
    scripts: [],
  },
  ScrollList: {
    type: "ScrollList",
    description:
      "A list that scrolls: a fixed pool of rows (as many as fit), moved by the mouse wheel and a scroll bar. Fill it with f.<id>:SetData(list); OnRowUpdate fills each row (row.text by default).",
    defaultSize: { w: 240, h: 160 },
    canHaveChildren: false,
    props: [
      p("rowHeight", "number", 18, "Each row's height."),
      p("items", "stringList", [], "Rows it starts with (and draws in the editor); empty: the editor draws placeholders."),
      fontProp("GameFontHighlightSmall"),
      p("stripes", "boolean", true, "Every other row slightly lighter."),
      p("selectable", "boolean", true, "A clicked row stays marked."),
      p("backdrop", "boolean", true, "A dark background behind the rows."),
      ...frameCommon,
    ],
    scripts: ["OnRowUpdate", "OnRowClick", ...showScripts, "OnSizeChanged", "OnEnter", "OnLeave"],
  },
  Slider: {
    type: "Slider",
    description: "A slider, horizontal or vertical, from min to max in steps.",
    defaultSize: { w: 160, h: 17 },
    canHaveChildren: false,
    props: [
      p("orientation", "enum", "HORIZONTAL", "Which way it slides.", ["HORIZONTAL", "VERTICAL"]),
      p("min", "number", 0, "The smallest value."),
      p("max", "number", 100, "The largest value."),
      p("value", "number", 50, "The value it starts at."),
      p("step", "number", 1, "The step between values."),
      tooltip,
      ...frameCommon,
    ],
    scripts: ["OnValueChanged", "OnMouseUp", "OnEnter", "OnLeave", ...showScripts],
  },
  StatusBar: {
    type: "StatusBar",
    description: "A bar that fills from min to max (health, progress).",
    defaultSize: { w: 160, h: 16 },
    canHaveChildren: false,
    props: [
      p("min", "number", 0, "The empty value."),
      p("max", "number", 100, "The full value."),
      p("value", "number", 60, "The value it starts at."),
      p("color", "color", "#1fbf1f", "The bar's colour."),
      p("text", "string", "", "Text over the bar (f.<id>.text); empty: none."),
      tooltip,
      ...frameCommon,
    ],
    scripts: ["OnValueChanged", ...mouseScripts, ...showScripts],
  },
  Tabs: {
    type: "Tabs",
    description:
      "A row of tab buttons along its top; each tab shows one page, the Tabs widget's child Frames in order (a page without anchors fills the area under the row). f.<id>:Select(i) switches.",
    defaultSize: { w: 360, h: 240 },
    canHaveChildren: true,
    props: [
      p("tabs", "stringList", ["General", "Options"], "The tabs' titles, one per page."),
      p("selected", "number", 1, "The tab shown first (and in the editor)."),
      ...frameCommon,
    ],
    scripts: ["OnTabSelected", ...showScripts, "OnSizeChanged"],
  },
  Dropdown: {
    type: "Dropdown",
    description:
      "A button that opens a menu of choices. Items are texts, or \"value=Text\" to give a choice a value of its own. f.<id>:SetValue(v), :GetValue(), :SetItems(list).",
    defaultSize: { w: 160, h: 24 },
    canHaveChildren: false,
    props: [
      p("items", "stringList", ["One", "Two", "Three"], "The choices."),
      p("value", "string", "", "The value chosen at the start; empty: the first."),
      tooltip,
      ...frameCommon,
    ],
    scripts: ["OnSelect", "OnEnter", "OnLeave", ...showScripts],
  },
};

export const WIDGET_TYPES = Object.keys(CATALOG) as WidgetType[];

/** The spec of a property, if the type has it. */
export function propSpec(type: WidgetType, name: string): PropSpec | undefined {
  return CATALOG[type]?.props.find((s) => s.name === name);
}

/** A property's value, or its default from the catalog. */
export function prop<T = unknown>(w: { type: WidgetType; props: Record<string, unknown> }, name: string): T {
  const v = w.props?.[name];
  if (v !== undefined && v !== null) return v as T;
  return propSpec(w.type, name)?.default as T;
}

/** Regions (no frame of their own): they hold nothing and take no scripts. */
export function isRegion(type: WidgetType): boolean {
  return type === "Text" || type === "Texture";
}
