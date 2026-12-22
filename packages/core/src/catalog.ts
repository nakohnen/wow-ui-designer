// The widget catalog: what each widget type is, its default size, whether it
// holds other widgets, its properties (with defaults) and the scripts it
// can bind. The editor builds its property panel from it, the MCP server
// hands it to the model, and the drawing and the Lua generator read the
// defaults from it.

import type { ColumnKind, PropSpec, ScriptName, TableColumn, WidgetSpec, WidgetType } from "./types.js";
import { FONT_NAMES } from "./font.js";
import { gameFrameSpec } from "./gameFrames.js";

export const STRATA = ["", "BACKGROUND", "LOW", "MEDIUM", "HIGH", "DIALOG", "FULLSCREEN", "FULLSCREEN_DIALOG", "TOOLTIP"];
export const JUSTIFY_H = ["LEFT", "CENTER", "RIGHT"];
export const JUSTIFY_V = ["TOP", "MIDDLE", "BOTTOM"];
export const LAYERS = ["BACKGROUND", "BORDER", "ARTWORK", "OVERLAY"];
export const BACKDROPS = ["none", "dark", "inset", "tooltip"];
export const COLUMN_KINDS = ["text", "icon", "money", "item"];
export const ROW_STYLES = ["text", "item"];

/** A Table's columns when it has none set. */
export const DEFAULT_COLUMNS: TableColumn[] = [
  { key: "item", title: "Item", kind: "item" },
  { key: "count", title: "Count", width: 50, justify: "RIGHT" },
  { key: "price", title: "Price", width: 110, justify: "RIGHT", kind: "money" },
];
/** The room the scroll bar takes at a list's right (barRoom's default): the bar, 10 wide, and a gap of 2. */
export const BAR_ROOM = 12;

/** A Table's heading row height (its headerHeight prop's default). */
export const TABLE_HEADER_HEIGHT = 20;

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

/** The default height of a Tabs widget's row of tab buttons (its tabHeight prop); its pages sit under it. */
export const TAB_ROW_HEIGHT = 24;
/** The size of a resize grip (the game's own grip textures are 16x16). */
export const GRIP_SIZE = 16;
/** Where a ResizeGrip without anchors sits: this far in from its parent's bottom right (as AH Broadcast's). */
export const GRIP_INSET = 2;
/** The width of a ScrollList's scroll bar. */
export const SCROLLBAR_WIDTH = 10;

/** An item button's size in the game's bags and character window (ItemSlot's size, ItemGrid's slotSize). */
export const ITEM_SLOT_SIZE = 37;
/** The gap between two slots of an ItemGrid (the game's bags: 4). */
export const ITEM_SLOT_SPACING = 4;
/** The empty bag slot's texture (an ItemSlot's and an ItemGrid's emptyTexture default). */
export const EMPTY_SLOT_TEXTURE = "Interface\\PaperDoll\\UI-Backpack-EmptySlot";

const p = (name: string, type: PropSpec["type"], def: unknown, description: string, options?: string[]): PropSpec =>
  options ? { name, type, default: def, options, description } : { name, type, default: def, description };

const sampleRowsProp = (what: string) =>
  p("sampleRows", "rows", "fill", `In the editor only: how many sample rows are drawn. fill: as many as fit; a number: that many (0: empty, as SetData({}) shows it, with emptyText); samples: as many as ${what}.`);
const barRoomProp = p("barRoom", "number", BAR_ROOM, "The room the scroll bar takes at the right: the rows end this far from the right edge (the bar, 10 wide, sits at the edge). AH Broadcast's lists leave 14, DreamTeam's 26.");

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
      p("justifyH", "enum", "CENTER", "Where the text sits. CENTER: the template's (a long text runs over the edges); LEFT or RIGHT: 8 in from that edge, cut with ... when too long.", JUSTIFY_H),
      p("disabled", "boolean", false, "Starts disabled (grey, can't be clicked)."),
      p("selected", "boolean", false, "Drawn lit, as a chosen sort or filter button (LockHighlight)."),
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
      p("text", "string", "Text", "The text. |cffRRGGBB...|r colours a part (the editor draws it too), |Tpath:size|t puts a texture in it (the editor draws coins and arrows, else a box), || is a bar."),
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
      "A list that scrolls: a fixed pool of rows (as many as fit), moved by the mouse wheel and a scroll bar. Fill it with f.<id>:SetData(list); OnRowUpdate fills each row further. " +
      "rowStyle text: row.text shows the item (or item.text). rowStyle item: row.icon, row.name in the item quality's colour and row.value at the right, from { icon =, name =, quality =, value = } (a number value is copper, shown as money).",
    defaultSize: { w: 240, h: 160 },
    canHaveChildren: false,
    props: [
      p("rowHeight", "number", 18, "Each row's height."),
      p("items", "stringList", [], "Rows it starts with (and draws in the editor); empty: the editor draws placeholders. With rowStyle item: \"Name;quality;value;icon\" (quality 0-7, value a number of copper or a text; all but the name optional)."),
      sampleRowsProp("items has (fill when it has none)"),
      p("emptyText", "string", "", "Shown over the rows when there are none (as a Table's); empty: nothing."),
      barRoomProp,
      p("rowStyle", "enum", "text", "text: one text per row. item: an icon, the name in its quality's colour and a value at the right (AH Broadcast's price list).", ROW_STYLES),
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
      p("tabHeight", "number", TAB_ROW_HEIGHT, "The height of the row of tabs; the pages start under it."),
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
  Table: {
    type: "Table",
    description:
      "A list with column headings: a fixed pool of rows (as many as fit) with a scroll bar beside them, not over them. Fill it with f.<id>:SetData(list): each item gives its cells by column key " +
      "(item.cells[key], else item[key]); a column's kind says how a cell shows: text, icon (a texture), money (copper) or item ({ icon =, name =, quality = } or a name). " +
      "Clicking a heading sorts by that column (again: the other way) and calls OnSortChanged; OnRowUpdate fills a row further, OnRowClick, OnRowEnter for a tooltip. emptyText shows when there are no rows.",
    defaultSize: { w: 360, h: 200 },
    canHaveChildren: false,
    props: [
      p("columns", "columns", DEFAULT_COLUMNS, "The columns, left to right: key (a Lua identifier), title, width (0: share the rest), minWidth (with fit first), justify, kind (text, icon, money, item), sortable, sample (values for the editor's rows)."),
      p("fit", "enum", "share", "How the columns fit the width. share: columns with a width keep it, the others share the rest. first: as AH Broadcast's tables: the first column takes what the others leave; when that's less than its minWidth (default half its width), every column shrinks alike (to 30% at most). Refits on resize.", ["share", "first"]),
      sampleRowsProp("the longest column sample has"),
      barRoomProp,
      p("rowHeight", "number", 18, "Each row's height."),
      p("headerHeight", "number", TABLE_HEADER_HEIGHT, "The heading row's height; 0: no headings."),
      fontProp("GameFontHighlightSmall"),
      p("headerFont", "font", "GameFontNormalSmall", "The headings' font.", FONT_NAMES),
      p("sortable", "boolean", true, "Clicking a heading sorts by its column (a column can opt out with sortable false)."),
      p("sortColumn", "string", "", "The column key it starts sorted by; empty: unsorted (the order given)."),
      p("sortDescending", "boolean", false, "Starts sorted the other way (largest first)."),
      p("sortsItself", "boolean", true, "Sorts the rows itself by the column's values (numbers as numbers, items by name). Off: OnSortChanged must sort the list and call SetData."),
      p("emptyText", "string", "Nothing to show.", "Shown over the rows when there are none."),
      p("stripes", "boolean", true, "Every other row slightly lighter."),
      p("selectable", "boolean", true, "A clicked row stays marked."),
      p("backdrop", "boolean", true, "A dark background behind the rows."),
      ...frameCommon,
    ],
    scripts: ["OnRowUpdate", "OnRowClick", "OnRowEnter", "OnSortChanged", ...showScripts, "OnSizeChanged", "OnEnter", "OnLeave"],
  },
  Money: {
    type: "Money",
    description:
      "An amount of money (a FontString): copper shown as gold, silver and copper, with the game's coin colours or the coin icons. f.<id>:SetMoney(copper) changes it. Sizes itself like a Text.",
    defaultSize: { w: 0, h: 0 },
    canHaveChildren: false,
    props: [
      p("money", "number", 1234567, "The amount in copper (1 gold = 10000)."),
      p("coins", "enum", "letters", "letters: 12g 34s 56c with coloured letters; icons: the coin icons.", ["letters", "icons"]),
      p("short", "boolean", false, "Leaves the small coins out: copper when there's gold, silver from 100 gold on."),
      fontProp("GameFontHighlightSmall"),
      p("justifyH", "enum", "LEFT", "Horizontal alignment (when it has a width).", JUSTIFY_H),
      p("layer", "enum", "OVERLAY", "The draw layer.", LAYERS),
      p("hidden", "boolean", false, "Starts hidden."),
      p("alpha", "number", 1, "Opacity, 0 to 1."),
    ],
    scripts: [],
  },
  Custom: {
    type: "Custom",
    description:
      "A plain frame the addon draws into at run time (a price graph, buttons made from data): the editor draws a placeholder with its label. " +
      "The generated code makes the frame and calls the handler named by builder, h.<builder>(frame, f), so the addon can draw in it; bind OnSizeChanged to redraw when it's resized.",
    defaultSize: { w: 200, h: 120 },
    canHaveChildren: false,
    props: [
      p("builder", "string", "", "The handler that draws into it, called once as h.<builder>(frame, f) after the layout is built (a Lua identifier); empty: none."),
      p("label", "string", "drawn by the addon", "What the editor's placeholder says (not shown in the game)."),
      p("backdrop", "enum", "none", "none, dark, inset or tooltip, as a Frame's.", BACKDROPS),
      p("mouse", "boolean", false, "Takes mouse clicks (EnableMouse)."),
      tooltip,
      ...frameCommon,
    ],
    scripts: [...showScripts, "OnSizeChanged", "OnUpdate", ...mouseScripts, "OnMouseWheel"],
  },
  ItemSlot: {
    type: "ItemSlot",
    description:
      "One item button as the game's bags and character window show it: the empty-slot texture, the item's icon, a quality-coloured border (uncommon and better), " +
      "the stack count at the bottom right and a small note at the top left (an item level). f.<id>:SetItem(item, count, quality): item is an item id (its icon comes from the game), " +
      "an icon (path or file id) or { id =, icon =, link =, count =, quality = }; nil (or :Clear()) shows the empty slot. :SetNote(text), :SetSelected(on), :SetEmptyTexture(path), :GetItem(). " +
      "Marks: :SetGhost(on) (faded), :SetArrow(text, dir) (a small arrow at the top right, text left of it; dir RIGHT or LEFT; nil hides it), :SetPulse(on) (a blinking yellow border).",
    defaultSize: { w: ITEM_SLOT_SIZE, h: ITEM_SLOT_SIZE },
    canHaveChildren: false,
    props: [
      p("emptyTexture", "texture", EMPTY_SLOT_TEXTURE, "What an empty slot shows: the bag's empty slot, or a character window slot (Interface\\PaperDoll\\UI-PaperDoll-Slot-Head, ...)."),
      p("sample", "string", "", "In the editor only: the item drawn in it, \"Name;quality;count;icon\" (quality 0-7, all but the name optional); empty: the empty slot."),
      p("note", "string", "", "A small text at its top left (an item level); f.<id>:SetNote(text) changes it."),
      p("border", "boolean", true, "A border in the item quality's colour (uncommon and better), as the game's bags."),
      p("selected", "boolean", false, "Drawn lit (the game's checked glow), as a chosen item; f.<id>:SetSelected(on)."),
      p("ghost", "boolean", false, "Faded: the icon desaturated and half see-through, as an item that isn't there yet (a planned one); f.<id>:SetGhost(on)."),
      p("arrow", "boolean", false, "A small arrow at the top right (the item goes somewhere); f.<id>:SetArrow(text, dir), nil hides it."),
      p("arrowText", "string", "", "A small text left of the arrow (a count)."),
      p("arrowDir", "enum", "RIGHT", "Where the arrow points: RIGHT or LEFT.", ["RIGHT", "LEFT"]),
      p("pulse", "boolean", false, "A yellow border that blinks (its alpha pulses, an AnimationGroup); f.<id>:SetPulse(on)."),
      fontProp("NumberFontNormal"),
      p("noteFont", "font", "NumberFontNormalSmall", "The note's font.", FONT_NAMES),
      tooltip,
      ...frameCommon,
    ],
    scripts: ["OnClick", ...mouseScripts, "OnDragStart", "OnDragStop", "OnReceiveDrag", ...showScripts],
  },
  ItemGrid: {
    type: "ItemGrid",
    description:
      "A bag: a grid of item slots (ItemSlot's look) as many columns as fit its width, as many rows as fit its height, scrolling by rows with the mouse wheel and a scroll bar beside them. " +
      "f.<id>:SetData(items, empty): the items (each as ItemSlot:SetItem takes it: an id, an icon or { id =, icon =, link =, count =, quality = }), then `empty` empty slots after them. " +
      "An item table's note, ghost, arrow (true or a text), arrowDir and pulse mark its slot as ItemSlot's SetNote, SetGhost, SetArrow and SetPulse do. " +
      "OnSlotUpdate fills a slot further, OnSlotClick, OnSlotEnter for a tooltip (leaving hides it), OnSlotDragStart and OnSlotDragStop for dragging; a clicked item stays marked (matched by itself or its key). " +
      ":GetData(), :GetSelected(), :SetSelected(item). emptyText shows when there are no items.",
    defaultSize: { w: 220, h: 160 },
    canHaveChildren: false,
    props: [
      p("slotSize", "number", ITEM_SLOT_SIZE, "Each slot's width and height."),
      p("spacing", "number", ITEM_SLOT_SPACING, "The gap between two slots."),
      p("samples", "stringList", [], "In the editor only: the items drawn, \"Name;quality;count;icon;marks\" (marks: a comma list of ghost, pulse, arrow, arrow=TEXT, left, note=TEXT); empty: made-up items."),
      p("sampleRows", "rows", "fill", "In the editor only: how many sample items are drawn. fill: every slot that fits (less sampleEmpty); a number: that many (0: none, as SetData({}) shows it, with emptyText); samples: as many as samples has."),
      p("sampleEmpty", "number", 0, "In the editor only: empty slots drawn after the sample items (SetData's second value)."),
      p("emptyText", "string", "Nothing to show.", "Shown at the top left when there are no items."),
      p("emptyTexture", "texture", EMPTY_SLOT_TEXTURE, "What an empty slot shows."),
      p("border", "boolean", true, "Quality-coloured borders on the items (uncommon and better)."),
      fontProp("NumberFontNormal"),
      barRoomProp,
      p("selectable", "boolean", true, "A clicked item stays marked."),
      p("backdrop", "boolean", false, "A dark background behind the slots."),
      ...frameCommon,
    ],
    scripts: ["OnSlotUpdate", "OnSlotClick", "OnSlotEnter", "OnSlotDragStart", "OnSlotDragStop", ...showScripts, "OnSizeChanged", "OnEnter", "OnLeave"],
  },
  GameFrame: {
    type: "GameFrame",
    description:
      "A stand-in for one of the game's own windows (AuctionHouseFrame, CharacterFrame, ...; game_frames lists them): it isn't created, its children are added to it once it exists. " +
      "Use it as a layout's root to change that window (a ResizeGrip, a GameTab, buttons on its regions), or anywhere as something to anchor to. Its size and anchors only place the picture.",
    defaultSize: { w: 400, h: 300 },
    canHaveChildren: true,
    props: [
      p("frame", "string", "AuctionHouseFrame", "The game frame's global name: one from the game-frame catalog, or any global frame name (then give its size)."),
      p("addon", "string", "", "The addon that makes it, when it's loaded later (e.g. Blizzard_AuctionHouseUI); empty: the catalog's, or always there."),
      p("title", "string", "", "The title drawn on the stand-in; empty: the catalog's (or the frame's name)."),
      p("tabSystem", "enum", "", "How it switches its own tabs; empty: the catalog's (none for a frame it doesn't know).", ["", "none", "displayMode", "panelTemplates"]),
    ],
    scripts: ["OnAttached", "OnShow", "OnHide", "OnSizeChanged"],
  },
  ResizeGrip: {
    type: "ResizeGrip",
    description:
      "The resize triangle: dragging it resizes its parent (a Window, a Frame or a GameFrame) between the min and max sizes, with the game's grip textures. Without anchors it sits at the parent's bottom right. " +
      "On a game frame the game keeps placing the window as before; with remember the size comes back each time the window shows.",
    defaultSize: { w: GRIP_SIZE, h: GRIP_SIZE },
    canHaveChildren: false,
    props: [
      p("minW", "number", 0, "Smallest width; 0: the frame's own width when the grip is made (a game frame never gets smaller than the game made it)."),
      p("minH", "number", 0, "Smallest height; 0: the frame's own height when the grip is made."),
      p("maxW", "number", 0, "Largest width; 0: up to the screen's right edge."),
      p("maxH", "number", 0, "Largest height; 0: down to the screen's bottom edge."),
      p("remember", "boolean", false, "Keeps the size and sets it again whenever the frame shows (in savedVariable, else for the session only)."),
      p("savedVariable", "string", "", "With remember: the global name of a SavedVariables table of your addon's (declared in its TOC) to keep sizes in, under \"<layout>.<grip id>\"."),
      tooltip,
      p("hidden", "boolean", false, "Starts hidden."),
    ],
    scripts: ["OnResized", "OnEnter", "OnLeave"],
  },
  GameTab: {
    type: "GameTab",
    description:
      "A tab added to a game frame's tab row, after the game's own tabs (the auction house's through LibAHTab when it's there, as Auctionator and AH Broadcast do; others the PanelTemplates way). " +
      "Choosing it hides the frame's own content and shows the tab's panel: its child Frames (a Frame without anchors fills the frame's content region). Choosing a game tab again gives the content back. Its parent must be a GameFrame with a tab system.",
    defaultSize: { w: 90, h: 32 },
    canHaveChildren: true,
    props: [
      p("text", "string", "My Tab", "The tab's text."),
      p("title", "string", "", "The game frame's title while the tab is chosen; empty: the text."),
      p("selected", "boolean", false, "In the editor only: drawn as the chosen tab, with its panel instead of the frame's content. In the game the frame opens on its own tab."),
      tooltip,
      p("hidden", "boolean", false, "Starts hidden."),
    ],
    scripts: ["OnTabSelected", "OnEnter", "OnLeave"],
  },
};

/** The type's default size; a GameFrame's is its game window's (from the game-frame catalog). */
export function defaultSizeOf(w: { type: WidgetType; props: Record<string, unknown> }): { w: number; h: number } {
  if (w.type === "GameFrame") {
    const spec = gameFrameSpec(w.props?.frame ?? CATALOG.GameFrame.props[0].default);
    if (spec) return spec.size;
  }
  return CATALOG[w.type]?.defaultSize ?? { w: 100, h: 100 };
}

/** The height of a Tabs widget's row of tabs. */
export function tabRowHeight(w: { type: WidgetType; props: Record<string, unknown> }): number {
  const v = Number(prop(w, "tabHeight"));
  return Number.isFinite(v) && v >= 0 ? v : TAB_ROW_HEIGHT;
}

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
  return type === "Text" || type === "Texture" || type === "Money";
}

/** Widgets that are a FontString sized by their text (Text, Money). */
export function isTextLike(type: WidgetType): boolean {
  return type === "Text" || type === "Money";
}

/** A Table's columns (its prop, else the defaults), each with its kind and justify filled in. */
export interface ColumnInfo {
  key: string;
  title: string;
  /** 0: shares the rest. */
  width: number;
  /** 0: none given. */
  minWidth: number;
  justify: "LEFT" | "CENTER" | "RIGHT";
  kind: ColumnKind;
  sortable: boolean;
  sample?: string[];
}

export function tableColumns(w: { type: WidgetType; props: Record<string, unknown> }): ColumnInfo[] {
  const raw = prop<unknown>(w, "columns");
  const list = Array.isArray(raw) ? (raw as TableColumn[]) : DEFAULT_COLUMNS;
  return list
    .filter((c) => c && typeof c === "object")
    .map((c) => ({
      key: String(c.key ?? ""),
      title: String(c.title ?? ""),
      width: Number(c.width) > 0 ? Number(c.width) : 0,
      minWidth: Number(c.minWidth) > 0 ? Number(c.minWidth) : 0,
      justify: (c.justify === "CENTER" || c.justify === "RIGHT" ? c.justify : "LEFT") as ColumnInfo["justify"],
      kind: (COLUMN_KINDS.includes(String(c.kind)) ? c.kind : "text") as ColumnKind,
      sortable: c.sortable !== false,
      ...(Array.isArray(c.sample) ? { sample: c.sample.map(String) } : {}),
    }));
}
