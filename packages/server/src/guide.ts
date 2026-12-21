// Short texts for the model: the server's instructions and the "how to design
// a window" guide (served as an MCP resource and a prompt).

export const INSTRUCTIONS = `WoW UI Designer: build windows for World of Warcraft addons as layouts, look at pictures of them, and generate the Lua.
Start with list_layouts or create_layout, then add_widget / update_widget, and call render after each few changes to see the result. Read the resource designer://guide (or the prompt design-window) for how anchors work.`;

export const GUIDE = `# How to design a window with WoW UI Designer

A **layout** is one addon window: a tree of widgets under a root **Window**
(a movable frame with a title bar and a close button). Every widget has an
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

## Style

Keep to the game's look: 12–16 pixel margins, buttons about 22 high,
labels in GameFontNormal (gold) and values in GameFontHighlight (white),
related controls lined up on the same edges.
`;
