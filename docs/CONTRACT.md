# WoW UI Designer: the contract between its parts

Draft 0.5, 21 Dec 2026 (0.5: ItemSlot and ItemGrid, the game's item buttons and a bag of them, with drag scripts; NumberFontNormalSmall; Oracle's texture and object questions; 0.4: sample rows and empty lists, columns that fit, barRoom, layout states, hidden widgets left out without the guides, Button selected and justifyH; 0.3: Table, Money and Custom widgets, item rows, colour and texture codes in drawn text, more fonts; 0.2: changing the game's own windows; the game's anchor rule; Tabs.tabHeight). A local web app that designs WoW addon windows by drag
and drop and generates Lua for them, with an MCP server so an LLM can build
layouts and see pictures of them.

Three parts, built at the same time against this file and
`packages/core/src/types.ts`:

- **core** (`packages/core`): the model, the anchor maths, the widget
  catalog, the drawing (SVG, PNG), the Lua generator, the operations.
  Pure TypeScript, no DOM: it runs in the browser and in Node.
- **server** (`packages/server`): the local HTTP server for the editor, the
  project folder on disk, live updates to open editors, and the MCP server.
- **editor** (`packages/editor`): the drag-and-drop editor in the browser.

Change this file and `types.ts` only together; a part that needs something
more says so in its report instead of inventing it.

## Stack

- TypeScript (strict), ES modules, Node 26 (installed), npm workspaces.
- core: no runtime dependencies except a font measuring library
  (`opentype.js` or `fontkit`) and, for PNG in Node only, `@resvg/resvg-js`
  (imported only from `core/src/png.ts`, so the browser build never pulls it).
- editor: Vite + React (TypeScript). No UI kit beyond what's needed.
- server: Node `http` or a small framework; `@modelcontextprotocol/sdk`
  for MCP; `ws` for live updates.
- Tests: Vitest in every package. The core's Lua output is also run with
  `lua5.1` against a mock of the game's frame API (see "Lua").

## Look

A look-alike of the game's default UI, drawn by the tool itself (no game
art): dark panels with a gold-brown border and a title bar for `Window`;
red-brown panel buttons with gold text; the check box, the input box, tab
buttons, scroll bars, sliders, bars, dropdowns in the same spirit. Plain,
not flashy. One bundled open font (OFL, with its licence file) stands in for
the game's fonts; the font names (`FONTS` in `core/src/font.ts`: the
GameFont Normal, Highlight, Disable, Red and Green families in their sizes,
`GameFontNormalHuge`, `NumberFontNormal`, `NumberFontNormalSmall`, `ChatFontNormal`) map to size and
colour (gold `#ffd100` for Normal, white for Highlight, grey for Disable).
Another font name is a validation warning, not an error: it's drawn as its
name suggests (Small 10, Large 16, Huge 20; Highlight white, ...) and used as
it is in the generated code.
Text is measured with the same font file everywhere, so a picture made in
Node and the editor's canvas agree to the pixel. The stand-in font is a
little narrower than the game's Friz Quadrata: about 6% over ordinary text,
up to 25–30% on digits; so a text that just fits in the designer may be cut
in the game (leave some room, mostly for numbers). There's no scale factor:
it would make the drawn letters disagree with their measured boxes.

Drawn text understands the game's codes: `|cAARRGGBB…|r` colours a part,
`|Tpath:height…|t` puts a texture in the line (as wide as the font's size;
the coin icons and the Arrow-Up/Arrow-Down sort arrows are drawn as such,
other textures as a small box), `||` is a bar. A character the font lacks
(▮, ▲, →) is drawn as a box of 0.6 em. A Button's text isn't cut at the
button's edges (the template's text has no width of its own).
`RenderOptions.guides: false` leaves out the design aids: the dashed
outlines of frames without a backdrop, and hidden widgets (a `hidden` prop,
also through a state; with what they hold), which are otherwise drawn faint (render tool `guides`, render.png `?guides=0`,
`scripts/render.mjs … noguides`).

## Lists, money and what the addon draws

- **Table** (`columns`: `{ key, title?, width?, justify?, kind?, sortable?,
  sample? }[]`; `kind` text, icon, money or item): headings in the top
  `headerHeight` (default 20; 0 none), rows of `rowHeight` under them,
  a scroll bar `SCROLLBAR_WIDTH` wide at the right **beside** the rows (2
  apart); columns with a width get it, the others share the rest equally;
  a cell's text is inset 4 on both sides; icons are min(rowHeight − 2, 16)
  square; an item cell's name starts 4 after its icon (`table.ts`). The
  designer draws every row that fits with sample values per column kind
  (`sample` overrides them). A heading sorts by its column (again: the
  other way) and shows the game's arrow texture; `sortsItself` sorts by the
  values (numbers as numbers, items by name), else `OnSortChanged` sorts and
  calls SetData. `emptyText` shows when there are no rows.
- `sampleRows` (Table, ScrollList; editor only): "fill" (default: every
  row that fits; a ScrollList its items, or placeholders), a number of rows,
  or "samples" (a Table: as many as its longest column `sample`, shorter
  samples left blank; a ScrollList: its items). 0 draws `emptyText` where
  the Lua shows it after `SetData({})`: GameFontDisableSmall, 6 in from the
  rows' top left, as wide as the rows less 12, wrapping.
- `barRoom` (default 12): the rows and headings end this far from the
  right; the bar, 10 wide, sits at the edge. (AH Broadcast's trade lists
  leave 14, DreamTeam's Table 26.)
- Table `fit`: "share" (as before) or "first", AH Broadcast's
  `TradeUI.Fit`: the first column takes what the others leave while that's
  at least its `minWidth` (default half its `width`); below that every
  column is `floor(own × scale)` with scale = max(0.3, inner / (others +
  minWidth)), the first's own being its minWidth. The generated Lua fits
  the same way on every OnSizeChanged. (AH Broadcast's fit also keeps a gap
  of 6 between columns and an icon before the first; here the cells' inset
  of 4 does that.)
- **ScrollList** `rowStyle: "item"`: an icon, the name in its quality's
  colour, a value at the right (a number is copper, shown short). `items`
  samples: `"Name;quality;value;icon"`.
- **Money** (a FontString, sized like a Text): `money` in copper, `coins`
  letters (`12g 34s 56c`, the letters in the coin colours, as AH Broadcast)
  or icons, `short` leaves the small coins out.
- **Custom**: a plain frame; the editor draws a placeholder with its
  `label`; the generated code calls `h.<builder>(frame, f)` once the layout
  is built (a stub is written for it) so the addon draws into it.

## Items: slots and bags

- **ItemSlot** (a Button, default 37 x 37, the game's item button): props
  `emptyTexture` (default `Interface\PaperDoll\UI-Backpack-EmptySlot`; a
  character-window slot is `Interface\PaperDoll\UI-PaperDoll-Slot-<Slot>`),
  `sample` (editor only: `"Name;quality;count;icon"`, empty: the empty
  slot), `note` (a small text at the top left, e.g. an item level), `border`
  (quality-coloured border for quality 2 and up), `selected`, `font` (the
  count's, NumberFontNormal), `noteFont` (NumberFontNormalSmall). Scripts:
  OnClick, OnEnter, OnLeave, OnMouseDown, OnMouseUp, OnDragStart,
  OnDragStop, OnReceiveDrag, OnShow, OnHide. The drawing: a dark inset
  square; with a sample, an icon placeholder, the border, the count at the
  bottom right when above 1, the note; empty, the texture's slot name
  faintly (Head); selected, a gold glow. The Lua (`MakeItemSlot`):
  textures `b.empty`, `b.icon`, `b.border`
  (`Interface\Common\WhiteIconFrame`, tinted), `b.mark`
  (`Interface\Buttons\CheckButtonHilight`, ADD), font strings `b.count`
  and `b.note`, the game's highlight and pushed textures, clicks on both
  buttons, drag on the left one; `b:SetItem(item, count, quality)` (an item
  id: its icon through `C_Item.GetItemIconByID`, else `GetItemIcon`, else
  `GetItemInfo`, else the question mark, its quality through
  `C_Item.GetItemQualityByID` or `GetItemInfo`; an icon path or file id; or
  `{ id, icon, link, count, quality }`; nil: empty), `b:Clear()`,
  `b:GetItem()`, `b:SetNote(text)`, `b:SetSelected(on)` (a state's
  `selected` calls it), `b:SetEmptyTexture(path)`.
  **Marks** (added 21 Dec), props and methods: `ghost` /
  `b:SetGhost(on)`: the icon desaturated, icon and border at alpha 0.4, the
  count at 0.8 (an item that isn't there yet; `b.ghost`); `arrow`,
  `arrowText`, `arrowDir` / `b:SetArrow(text, dir)`: `b.arrow`
  (`Interface\ChatFrame\ChatFrameExpandArrow`, 0.38 of the slot's width,
  at least 8, at the top right; dir `RIGHT` or `LEFT`, LEFT by flipping its
  texture coordinates) and `b.arrowText` (the note's font, gold, left of
  the arrow); nil or false hides both, true shows the arrow alone;
  `pulse` / `b:SetPulse(on)`: `b.pulse` (WhiteIconFrame tinted gold, on
  OVERLAY, above the quality border) with `b.pulseAnim`, an
  AnimationGroup looping BOUNCE of one Alpha animation 1 to 0.15 in 0.55 s.
  The drawing: a ghost's icon and border at 40 % opacity, the border grey;
  the pulse as a 2.5 wide gold border (at its brightest); the arrow as a
  small gold triangle at the top right with its text left of it.
- **ItemGrid** (a Frame, a bag): props `slotSize` (37), `spacing` (4),
  `samples` ("Name;quality;count;icon;marks", marks a comma list of ghost,
  pulse, arrow, arrow=TEXT, left, note=TEXT), `sampleRows` (fill | a number | samples: how many sample
  items), `sampleEmpty` (empty slots drawn after them), `emptyText`,
  `emptyTexture`, `border`, `font`, `barRoom` (12), `selectable` (true),
  `backdrop` (false). Geometry (`itemGridGeometry`, `itemGrid.ts`): columns
  = max(1, floor((width − barRoom + spacing) / (slotSize + spacing))), rows
  = floor((height + spacing) / (slotSize + spacing)); slot i at column i mod
  columns, row floor(i / columns), from the top left; the scroll bar, 10
  wide, at the right edge, shown when the rows needed exceed the rows that
  fit. The Lua (`MakeItemGrid`): a pool of ItemSlots (more made when it
  grows, placed again on every OnSizeChanged); `g:SetData(items, empty)`
  shows the items then `empty` empty slots (an item table's `note`, `ghost`,
  `arrow` (true or a text), `arrowDir` and `pulse` mark its slot; empty
  and hidden slots lose their marks, a hidden one stops pulsing); the wheel and the bar scroll by
  rows (`g:SetOffset(row)`); `emptyText` (`g.empty`) shows when there are no
  items; scripts `OnSlotUpdate (self, slot, data, index)`, `OnSlotClick
  (…, button)`, `OnSlotEnter` (leaving hides GameTooltip), `OnSlotDragStart
  (…, button)`, `OnSlotDragStop`; only item slots call them (empty slots
  don't); a clicked item stays marked while `selectable`, matched by the
  same table or the same `key`; `g:GetData()`, `g:GetSelected()`,
  `g:SetSelected(item)`.

Dragging an item between an addon's own frames is the addon's: the slots
only report OnDragStart/OnDragStop (OnReceiveDrag fires only for the game's
cursor, which an addon showing other characters' items mustn't use).

## Coordinates

Like the game: a widget's anchors place it relative to other widgets (or its
parent); offsets are x right, y **up**. `computeRects` turns that into
absolute rectangles on the simulated screen (top left origin, y down), for
drawing and for hit-testing in the editor. Rules as in the game: each anchor
point fixes what it names (TOPLEFT the left and top edges, RIGHT the right
edge and the vertical centre, CENTER both centres); per axis, both edges
fixed stretch the widget, one edge fixed places it with its size (a centre
on that axis is then ignored: TOPLEFT + RIGHT keeps the top and takes the
height from the size or the text), only a centre places the size around
it; no anchor centres the widget in its parent; a FontString without a
width takes its text's width. Anchor cycles and anchors to unknown widgets
are errors from `validate`. (Changed 21 Dec: before, a centre and an edge
on one axis stretched the widget, which the game doesn't do; AH Broadcast's
stats lines, TOPLEFT + RIGHT with no JustifyV, show at the top in game.)

## States

`Layout.states: { name, show?, hide?, props?, note? }[]` and
`startState?`. A widget some state's `show` names is shown only in the
states that name it (mutually exclusive groups); `hide` hides a widget in
that state (it shows again, as laid out, in the others); `props` overrides
props by widget id while the state is on: text, title, disabled, checked,
selected, money, hidden (others are drawn but warned about: SetState
doesn't change them). `applyState(layout, name)` gives the layout as it
looks in a state; `renderSVG`/`renderPNG` take `state`, the editor has a
state picker on the canvas, MCP `render` takes `state`, render.png
`?state=`. The Lua gets `f:SetState(name)` and `f:GetState()`: it puts
back the layout's values of every overridden prop and every hidden-by-state
widget, applies the state's props, then shows and hides; Create starts in
`startState` (once more when a game frame's parts are made). States are
set with `setLayout`; renaming and removing widgets keeps them in step.
Widget ids SetState and GetState are taken when a layout has states.

## Changing the game's own windows

A layout can add to one of the game's windows instead of making its own.

- **The game-frame catalog** (`GAME_FRAMES` in `core/src/gameFrames.ts`,
  `game_frames` over MCP; `GameFrameSpec` in `types.ts`): per window its
  global name, the Blizzard addon that makes it later (absent: always
  there), its usual size and place, its title, its own tabs and their
  template, its tab system (`displayMode`: the auction house's
  SetDisplayMode; `panelTemplates`: PanelTemplates_SetNumTabs/SetTab;
  `tabSystem`: the newer TabSystem, not joinable yet; `none`), and its
  **regions**: named parts placed by anchors on the frame (content,
  titleBar, closeButton, below, lastTab), each optionally on the game's
  own object (`key`, e.g. `CloseButton`, `Tabs.#last`). Entries say what's
  `uncertain` on this client.
- **GameFrame** widget (props `frame`, `addon`, `title`, `tabSystem`;
  scripts OnAttached, OnShow, OnHide, OnSizeChanged): a stand-in for a game
  window, as a layout's root (`newLayout(name, { gameFrame })`) or anywhere
  as an anchor target. It isn't created; its anchors and size place only
  the picture (default: the catalog's place and size). Its children are
  additions, built once the window exists. Not inside another GameFrame;
  additions to two GameFrames can't anchor to each other.
- **Anchor.region**: with relativeTo a GameFrame, the anchor hangs on that
  region (validate: the region must exist).
- **ResizeGrip** (minW/minH: 0 = the frame's own size when made; maxW/maxH:
  0 = up to the screen's edges; remember, savedVariable; script OnResized
  (self, width, height)): the resize triangle on a Window, Frame or
  GameFrame; no anchors: the parent's bottom right, 2 in.
- **GameTab** (text, title, selected (editor only), tooltip; script
  OnTabSelected (self, index, panel)): a tab after a GameFrame's own tabs;
  its rect is its place in the tab row (anchors ignored). Its child Frames
  are its page: "$parent" for a GameTab's children is the game frame, and a
  child Frame without anchors fills the frame's content region. Only on a
  GameFrame whose tab system is displayMode or panelTemplates. The canvas
  draws a GameTab's page (and the hit test finds it) only while it's
  `selected`; otherwise the game frame's own content is drawn, hatched.
- **Tabs.tabHeight** (default 24): the height of a Tabs widget's row.

The drawing shows the game's parts plainly in cooler colours with a hatched
edge (they aren't editable); additions look like the layout's own widgets.

## Core API (`packages/core/src/index.ts`)

```ts
export * from "./types";
export const CATALOG: Record<WidgetType, WidgetSpec>;
export function newLayout(name: string, opts?: { screen?: {w:number;h:number}; gameFrame?: string }): Layout; // a root Window, 400x300, centred; or a root GameFrame
export const GAME_FRAMES: Record<string, GameFrameSpec>;               // the game-frame catalog
export function anchorTargetRect(layout, rects, id, anchor): Rect;     // what an anchor hangs on (regions, "$parent" of a GameTab's child)
export function validate(layout: Layout): Issue[];
export function computeRects(layout: Layout): Record<string, Rect>;
export function applyOp(layout: Layout, op: Op): { layout: Layout; inverse: Op[] }; // never mutates its input; throws on invalid ops
export function applyOps(layout: Layout, ops: Op[]): { layout: Layout; inverse: Op[] };
export function hitTest(layout: Layout, x: number, y: number): string | null; // topmost widget at a screen point
export function renderSVG(layout: Layout, opts?: RenderOptions): string;
export function generateLua(layout: Layout, opts?: { existingHandlers?: string }): GeneratedLua;
export function newId(layout: Layout, type: WidgetType): string;   // "button1", "button2", ...
export function tableGeometry(w: Widget, r: Rect): TableGeometry;   // a Table's headings, rows, scroll bar, columns
export function formatMoney(copper: number, style?: MoneyStyle): string; // as the game shows money (|c or |T codes)
// Node only, from "@wow-ui-designer/core/png":
export function renderPNG(layout: Layout, opts?: RenderOptions): Promise<Uint8Array>;
```

Package name `@wow-ui-designer/core`.

## Lua

`generateLua` makes two files for the addon:

- `<name>.lua`, always regenerated:
  ```lua
  -- Generated by WoW UI Designer from <name>.layout.json. Don't edit: change the layout and generate again.
  local _, ns = ...
  ns.Layouts = ns.Layouts or {}
  ns.Layouts.<name> = {}
  -- Builds the window; returns a table of its frames by id. h: the handlers
  -- table (default ns.<handlers>).
  function ns.Layouts.<name>.Create(parent, h)
    ...
    return f
  end
  ```
  Plain `CreateFrame` calls with the templates named in the catalog,
  `SetPoint`/`SetSize`, properties, and `SetScript` calls that forward to
  `h.<handler>(self, ...)` when present. Built-in behaviour needs no
  handler: Windows move by dragging their title (when `movable`), resize
  with a grip (when `resizable`, with min and max sizes), close with Escape
  (when `escapeCloses`, through `UISpecialFrames` and a global name); a
  `tooltip` prop shows GameTooltip on enter; Tabs switch their panels;
  ScrollList builds a pool of rows and scrolls with the wheel and a scroll
  bar, calling `OnRowUpdate` to fill rows from `f.<id>:SetData(list)`.
  A Table (`MakeTable`) does the same under clickable headings: each item's
  cells by column key (`item.cells[key]`, else `item[key]`), filled by
  kind (FontString text; an icon texture; `FormatMoney`; an item's icon and
  quality-coloured name through `C_Item.GetItemQualityColor` when present),
  then `OnRowUpdate(self, row, item, index)`; `OnRowClick(self, row, item,
  index, button)`; `OnRowEnter(self, row, item, index)` (leaving hides
  GameTooltip); `OnSortChanged(self, column, descending)` after a heading
  click; `t:SetSort(key, descending)`, `t:GetSort()`, `t:GetData()`,
  `t:GetSelected()`. A Button `selected` calls LockHighlight; `justifyH`
  LEFT or RIGHT re-anchors its FontString 8 in from both edges (then it's
  cut when too long; CENTER keeps the template's, which runs over). A Money gets `f.<id>:SetMoney(copper)`. A Custom's
  builder is called last in its group (with OnAttached).
  Lua 5.1, no globals other than the optional global frame names (and a
  ResizeGrip's `savedVariable` table, through `_G[...]`).
  For a layout with GameFrames, Create builds the own frames at once and
  each game window's additions inside `WhenFrameExists(name, addon, build)`:
  at once when the window exists, else when its addon loads
  (`EventUtil.ContinueOnAddOnLoaded` when the client has it, else an
  ADDON_LOADED frame); once. `f.<gameFrame id>` is the game's frame then;
  OnAttached runs last. Nothing touches a game frame before it exists, and
  its scripts are only hooked (HookScript, hooksecurefunc). A ResizeGrip on
  a game frame clears "user placed" after a drag (the game keeps placing
  the window, as AH Broadcast's AHResize does) and sets a kept size again
  on each OnShow. A GameTab on the auction house uses LibAHTab-1-0 when it's
  loaded (shared with Auctionator and AH Broadcast), else does what it does
  (SetDisplayMode({}) empties the window, a hook on SetDisplayMode brings
  the game's tabs back); on a panelTemplates window it joins the tab row
  (named `<Frame>Tab<n>`, in `.Tabs` when there is one,
  PanelTemplates_SetNumTabs), hides the window's own children while chosen
  and shows them again on a game tab's PreClick, a PanelTemplates_SetTab to
  another tab, or the window closing. `f.<tab id>.panel` is its page's
  holder. Regions used by anchors become invisible frames on the game's
  object (`key`) or the catalog's anchors.
- `<name>Handlers.lua`, stubs for every bound handler, written only when
  missing; with `existingHandlers` (the file as it is), only stubs for
  handlers not in it yet are appended, nothing else changes.

The core's tests run every generated file with `lua5.1` against a mock of
the frame API (CreateFrame, regions, SetPoint, scripts, templates) and check
that it builds without errors and that the frames end up where
`computeRects` says.

## Server

- `wow-ui-designer serve --project <folder> [--port 4410]`: serves the
  editor, and a JSON API over the project folder:
  `<folder>/<name>.layout.json` are the layouts; generated files go to
  `<folder>/<addon output folder>` when the layout or the project config
  (`<folder>/designer.json`: `{ "output": "../MyAddon/UI" }`) says so.
  - `GET /api/layouts`, `GET/PUT/DELETE /api/layouts/:name`,
    `POST /api/layouts/:name/ops` (body `{ ops: Op[] }`),
    `GET /api/layouts/:name/render.png?scale=&ids=`,
    `POST /api/layouts/:name/generate` (writes the Lua files, returns paths).
  - A WebSocket `/ws`: `{ type: "layout", name, layout, by }` whenever a
    layout changes (from an editor or from MCP), so every open editor
    follows live.
- `wow-ui-designer mcp --project <folder>`: an MCP server over stdio (and
  `serve` also offers it as Streamable HTTP at `/mcp`). Both change the same
  files, so an editor open on `serve` shows what the LLM does as it does it.
  Tools (JSON schema inputs, plain-text errors the model can act on):
  - `list_layouts`, `get_layout(name)`, `create_layout(name, addon?, w?, h?, gameFrame?)`,
    `delete_layout(name)`;
  - `catalog()`: the widget types, their props, scripts and defaults, then
    the game frames a GameFrame can stand in for;
  - `game_frames(name?)`: the game-frame catalog: sizes, addons, tabs, tab
    systems and regions;
  - `apply_ops(name, ops)`: the same operations as the editor; returns the
    issues after the change;
  - `add_widget(name, type, parent, id?, anchors?, size?, props?)`,
    `update_widget(name, id, ...)`, `remove_widget(name, id)`,
    `set_script(name, id, script, handler)`: shortcuts over `apply_ops`;
  - `validate(name)`;
  - `render(name, scale?, showIds?, only?, fullScreen?, highlight?, background?, guides?)`:
    a PNG image (MCP image content) of the layout, so the model can look at its work;
  - `generate_lua(name, write?)`: the Lua files' text, written into the
    output folder when `write` is true.

## Editor

- Left: the palette (widget types, drag onto the canvas or onto a widget to
  nest it; then "Game frames": dropped on a fresh layout one turns it into
  a layout on that window, dropped elsewhere it's added as a stand-in to
  anchor to) and the tree of widgets (drag to reparent and reorder).
- The inspector shows a GameFrame's catalog entry (addon, size, tabs,
  regions, what's uncertain), and a Region choice on anchors to a GameFrame.
- A Table's columns are edited in the inspector (key, title, width or
  fill, justify, kind, sortable; add, move, remove; samples are kept).
- Middle: the canvas, drawn by `renderSVG`; select, move (drag), resize
  (handles), with snapping to other widgets' edges and centres and a grid;
  moving a widget rewrites its first anchor's offset (keeps its points),
  Alt-drag changes which point it anchors to; zoom and pan.
- Right: the properties of the selected widget (from the catalog), its
  anchors (point, relative to, relative point, x, y), and its scripts: each
  allowed script with a handler name field ("OnClick → OnSaveClick"), a
  button to bind it with a suggested name.
- Top: layouts in the project, new, undo/redo (inverse ops), save state,
  Generate Lua (shows the files, writes them), the issues list.
- Follows changes from the server's WebSocket (an LLM working through MCP
  moves things on screen).
