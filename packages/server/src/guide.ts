// Short texts for the model: the server's instructions and the "how to design
// a window" guide (served as an MCP resource and a prompt).

export const INSTRUCTIONS = `WoW UI Designer: build windows for World of Warcraft addons as layouts, look at pictures of them, and generate the Lua.
Start with list_layouts or create_layout, then add_widget / update_widget, and call render after each few changes to see the result. Read the resource designer://guide (or the prompt design-window) for how anchors work.`;

export const GUIDE = `# How to design a window with WoW UI Designer

A **layout** is one addon window: a tree of widgets under a root **Window**
(a movable frame with a title bar and a close button), or additions to one
of the game's own windows (see "Changing the game's own windows"). Every widget has an
id (a Lua identifier such as \`saveButton\`), a type, a parent, anchors, an
optional size, properties and scripts. \`catalog\` lists the types, their
properties (with defaults) and the scripts each one can react to.

## Placing widgets: anchors

WoW places a widget by pinning one of its points to a point of another
widget (its parent by default). The nine points are TOPLEFT, TOP, TOPRIGHT,
LEFT, CENTER, RIGHT, BOTTOMLEFT, BOTTOM, BOTTOMRIGHT.

An anchor is \`{ point, relativeTo?, relativePoint?, x?, y? }\`:
- \`point\`: the point of this widget that gets pinned;
- \`relativeTo\`: the id of the widget it's pinned to (default: the parent);
- \`relativePoint\`: the point on that widget (default: the same as \`point\`);
- \`x\`, \`y\`: an offset in pixels. **x grows to the right, y grows UP.**
  So "10 pixels in from the top-left corner" is
  \`{ point: "TOPLEFT", x: 10, y: -10 }\` (negative y goes down).

Common patterns:
- Top-left corner of the parent, with a margin: \`[{ point: "TOPLEFT", x: 12, y: -32 }]\`
  (a Window's title bar is about 24 pixels high, so start content near y = -30).
- Bottom-right button: \`[{ point: "BOTTOMRIGHT", x: -12, y: 12 }]\`.
- Below another widget: \`[{ point: "TOPLEFT", relativeTo: "nameLabel", relativePoint: "BOTTOMLEFT", y: -8 }]\`.
- Right of another widget: \`[{ point: "LEFT", relativeTo: "okButton", relativePoint: "RIGHT", x: 8 }]\`.
- Stretch across the parent: two anchors,
  \`[{ point: "TOPLEFT", x: 10, y: -30 }, { point: "BOTTOMRIGHT", x: -10, y: 40 }]\`
  (the two corners define the size; leave \`size\` out).
- As wide as the parent from a point at the left, keeping the height:
  \`[{ point: "TOPLEFT", x: 10, y: -52 }, { point: "RIGHT", x: -10 }]\`. As in the
  game, a point fixes only what it names: TOPLEFT the left and the top, RIGHT
  the right (its vertical centre counts only when nothing fixes the top or
  bottom), so the height comes from the size or the text.
- No anchors at all: centred in the parent.

One anchor needs a size (\`size: { w, h }\`, or the type's default). A Text
without a width takes the width of its text.

## Working loop

1. \`create_layout\` (or \`get_layout\` for an existing one).
2. \`add_widget\` for each part; ids are made up for you when left out.
3. \`render\` to look at the picture (with \`showIds: true\` to see which box is which).
4. Fix with \`update_widget\` (anchors, size, props) or \`remove_widget\`; \`undo\` goes back one change.
5. \`set_script\` to bind behaviour: e.g. OnClick of a button → handler \`OnSaveClick\`.
   The addon author writes these handler functions in the generated handlers file.
6. \`validate\` lists errors (anchor cycles, unknown widgets) and warnings.
7. \`generate_lua\` with \`write: true\` writes \`<name>.lua\` (always regenerated) and
   \`<name>Handlers.lua\` (created once; later only new stubs are appended).

Built in, no handler needed: windows move by their title when \`movable\`,
resize with a grip when \`resizable\`, close with Escape when \`escapeCloses\`;
a \`tooltip\` property shows a tooltip on hover; Tabs switch their panels;
ScrollList scrolls its rows (fill them in an \`OnRowUpdate\` handler).

## Lists, money and what the addon draws

- **Table**: a list with column headings. \`columns\` is a list of
  \`{ key, title, width, justify, kind, sortable, sample }\`: \`width\` 0 shares
  what the fixed columns leave; \`kind\` is text, icon (a texture), money
  (copper, shown as 12g 34s 56c) or item (an icon and the name in its
  quality's colour). The addon fills it with \`f.<id>:SetData(list)\`, each
  item giving its cells by column key (\`item.cells.price\` or \`item.price\`;
  an item cell takes \`{ icon, name, quality }\`). Clicking a heading sorts
  (\`sortsItself\`, or the addon in \`OnSortChanged\`); \`OnRowClick\`,
  \`OnRowEnter\` (a tooltip; leaving hides it) and \`OnRowUpdate\` are the
  row scripts. The picture fills it with sample rows; a column's \`sample\`
  sets its values. The scroll bar sits beside the rows.
- **ScrollList** with \`rowStyle: "item"\`: AH Broadcast's price list: icon,
  coloured name, value at the right. \`items\` like \`"Felcloth;3;12000"\`
  (name; quality 0-7; value in copper or a text; icon).
- **Money**: a FontString showing copper (\`money\`) with the coin colours or
  the coin icons; \`f.<id>:SetMoney(copper)\` changes it.
- **Custom**: a frame the addon draws into (a graph, buttons made at run
  time). The picture shows a placeholder with its \`label\`; the code calls
  the handler named in \`builder\` with \`(frame, f)\`; bind OnSizeChanged to
  redraw when it's resized.
- **ItemSlot**: one item button as the game's bags and character window
  draw it: \`emptyTexture\` when empty (the bag's empty slot, or
  \`Interface\\PaperDoll\\UI-PaperDoll-Slot-Head\` and the other slots), the
  item's icon, a quality-coloured border, the stack count and a small
  \`note\` (an item level). The code calls \`f.<id>:SetItem(item, count,
  quality)\` (an item id, an icon, or \`{ id, icon, link, count, quality }\`;
  nil empties it), \`:SetNote\`, \`:SetSelected\`. \`sample\`
  ("Name;quality;count") is what the picture draws in it. Scripts include
  OnDragStart, OnDragStop and OnReceiveDrag. Marks (props and methods):
  \`ghost\` / \`:SetGhost(on)\` (faded, an item not there yet), \`arrow\`,
  \`arrowText\`, \`arrowDir\` / \`:SetArrow(text, "RIGHT"|"LEFT")\` (a
  small arrow at the top right, a count left of it), \`pulse\` /
  \`:SetPulse(on)\` (a blinking yellow border).
- **ItemGrid**: a bag: slots of \`slotSize\` (37) \`spacing\` (4) apart, as
  many columns as fit its width, scrolling by rows. \`f.<id>:SetData(items,
  empty)\` shows the items, then \`empty\` empty slots; \`OnSlotClick\`,
  \`OnSlotEnter\` (a tooltip), \`OnSlotUpdate\`, \`OnSlotDragStart\`,
  \`OnSlotDragStop\`; a clicked item stays marked (the same table or key).
  An item table's \`note\`, \`ghost\`, \`arrow\` (true or a text),
  \`arrowDir\` and \`pulse\` mark its slot. The picture fills it with
  \`samples\` ("Name;quality;count;icon;marks", marks e.g.
  "arrow=5,pulse", "ghost", "left", "note=bank"; or made-up items) and
  \`sampleEmpty\` empty slots.
- Any text may carry the game's codes: \`|cffff2020red|r\` colours a part,
  \`|TInterface\\Buttons\\Arrow-Up-Up:12:12|t\` puts a texture in it (coins and
  arrows are drawn, other textures as a small box), \`||\` is a bar.
- \`sampleRows\` (Table, ScrollList): how many sample rows the picture draws:
  "fill", a number (0 shows \`emptyText\`, as the game does after
  \`SetData({})\`), or "samples" (as many as the column samples). A Table's
  \`fit: "first"\` fits columns as AH Broadcast's tables (the first column
  gives up width down to its \`minWidth\`, then all shrink alike), again on
  every resize; \`barRoom\` is the room the scroll bar takes at the right.
- **States**: \`setLayout\` with \`states: [{ name, show, hide, props }]\` (and
  \`startState\`). A widget some state shows is hidden in the others; \`props\`
  overrides text, title, disabled, checked, selected, money, hidden. \`render\`
  with \`state\` draws one (add \`guides: false\` to leave hidden widgets out);
  the Lua gets \`f:SetState(name)\`. A Button can be \`selected\` (lit) and
  have its text at one side (\`justifyH\`).
- Fonts: the catalog lists the ones the designer knows; another game font
  name is fine (a warning; it's drawn as its name suggests).

## Changing the game's own windows

A layout can also add to one of the game's windows (the auction house, the
character window, the mailbox, ...) instead of making a window of its own.
\`game_frames\` lists them: their global names, sizes, tabs and regions.

- Start with \`create_layout\` and \`gameFrame: "AuctionHouseFrame"\`: the root is
  a **GameFrame**, a stand-in drawn plainly with a hatched edge. It isn't
  created by the generated code; what you put in it is added to the game's
  window once that exists (a window made later, like the auction house, is
  waited for: its Blizzard addon has to load first).
- **ResizeGrip**: the resize triangle, as a child of a GameFrame (or of your
  own Window or Frame). Without anchors it sits at the bottom right. min 0
  keeps the game's own size as the smallest; \`remember\` with a
  \`savedVariable\` (a SavedVariables table of your addon's) keeps the size.
- **GameTab**: a tab after the game window's own tabs (\`text\`, and \`title\`
  for the window's title while it's chosen). Its child Frame is its page:
  without anchors it fills the window's content region; put your widgets in
  that Frame. Choosing the tab hides the game's content; choosing a game tab
  brings it back. Set \`selected: true\` to see the page in the picture (the
  game still opens on its own tab). Only windows whose tabSystem is
  displayMode or panelTemplates take a GameTab.
- **Regions**: anchor to a named part of the game window with \`region\`, e.g.
  a button right after the game's tabs:
  \`{ point: "TOPLEFT", relativeTo: "auctionHouse", region: "lastTab", relativePoint: "TOPRIGHT", x: 4 }\`.
  Other regions: \`content\`, \`closeButton\`, \`titleBar\`, \`below\` (the strip the tabs hang in).
- Plain widgets anchored to the GameFrame itself work too, e.g. a status line
  under it: \`{ point: "TOPRIGHT", relativeTo: "auctionHouse", relativePoint: "BOTTOMRIGHT", x: -8, y: -8 }\`.
- A GameFrame can also sit in a normal layout, just as something to anchor
  your own window to (say, beside the trade window). Additions to two
  different game windows can't anchor to each other.

## Style

Keep to the game's look: 12–16 pixel margins, buttons about 22 high,
labels in GameFontNormal (gold) and values in GameFontHighlight (white),
related controls lined up on the same edges.
`;
