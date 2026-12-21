# WoW UI Designer

Design World of Warcraft addon windows by drag and drop, and get Lua your
addon can load. An MCP server lets an LLM build layouts and look at
pictures of them.

- **core** (`packages/core`): the layout model, the widget catalog, the
  anchor maths, the operations (with undo), the drawing (SVG, and PNG in
  Node) and the Lua generator.
- **server** (`packages/server`): the local web server, the project folder,
  live updates, and the MCP server.
- **editor** (`packages/editor`): the drag-and-drop editor in the browser.

How the parts fit together is in [docs/CONTRACT.md](docs/CONTRACT.md).

## Layouts

A layout is a JSON file (`<name>.layout.json`): a tree of widgets under one
root, each placed with the game's anchors (`SetPoint`). The widget types are
Window, Frame, Button, CheckButton, EditBox, Text, Texture, ScrollList,
Slider, StatusBar, Tabs and Dropdown. Their properties, defaults and scripts
are in the catalog (`CATALOG` in the core, `catalog()` over MCP).

A few rules worth knowing:

- Offsets are the game's: x to the right, y **up**.
- No anchors: the widget is centred in its parent. Two anchors on opposite
  sides stretch it.
- A Text without a width is as wide as its text.
- A Tabs widget's pages are its child Frames, in order; a page without
  anchors fills the area under the tab row.
- Dropdown items are texts, or `value=Text`.

See `examples/settings.layout.json` and what it gives in `examples/out/`.

## The generated Lua

For a layout `Settings` the generator writes:

- `Settings.lua`, always regenerated (don't edit it):
  `ns.Layouts.Settings.Create(parent, h)` builds the window and returns its
  frames by id (`f.btnSave`, `f.list`, ...).
- `SettingsHandlers.lua`, yours to edit: a stub per handler you bound in the
  designer. When you generate again, only stubs for new handlers are added
  at its end.

Put both in your TOC (handlers first), then:

```lua
local f = ns.Layouts.Settings.Create(UIParent)
f.list:SetData({ "Linen Cloth", "Wool Cloth" })
f.window:Show()
```

Built in, with no code of yours: windows move by their title bar, resize
with a grip (between min and max sizes) and close with Escape; tooltips;
tabs switch pages (`f.tabs:Select(i)`); a ScrollList keeps a small pool of
rows and scrolls with the wheel and its bar (`f.list:SetData(items)`, rows
filled in `OnRowUpdate`); dropdowns open a menu (`:SetValue`, `:GetValue`,
`:SetItems`). The code is Lua 5.1 and sets no globals except the frame
names you give.

## Working on the core

```sh
cd packages/core
npm run build       # the font data, then tsc into dist/
npm test            # Vitest; the Lua tests need lua5.1 and luac5.1
npm run examples    # renders and generates examples/*.layout.json into examples/out
node scripts/render.mjs <layout.json> <out.png> [scale] [ids]
node scripts/generate.mjs <layout.json> <out folder>
```

The generated Lua is tested by running it with `lua5.1` against a mock of
the game's frame API (`packages/core/test/lua/uimock.lua`): it must build
without errors, put every frame where the designer draws it, reach the
handlers, switch tabs and scroll lists.

## Font

Text is drawn and measured with Marcellus (by Astigmatic, SIL Open Font
License 1.1, see `packages/core/fonts/OFL.txt`), standing in for the game's
fonts. The game's font names map to a size and colour (gold for Normal,
white for Highlight, grey for Disable).
