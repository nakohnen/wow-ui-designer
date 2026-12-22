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

## Screenshots

Widgets on the left, the layout in the middle, the selected widget's
anchors, properties and scripts on the right. A button dragged into a
window, with its anchor drawn as a dashed line:

![A button in a window](docs/screenshots/editor-button.png)

A Table with sample rows (item icons, quality colours, money), its columns
edited in the inspector:

![A table with sample rows](docs/screenshots/editor-table.png)

An ItemGrid (a bag of item buttons) and a single ItemSlot:

![An item grid](docs/screenshots/editor-item-grid.png)

A tab added to the game's auction house, after Buy, Sell and Auctions:

![A tab on the auction house](docs/screenshots/editor-auction-house-tab.png)

Generate Lua shows the generated files and can write them into your addon:

![The generated Lua](docs/screenshots/editor-generate-lua.png)

## Examples

Three layouts in `examples/`, drawn by the renderer (the same drawing the
MCP server gives an LLM, no editor needed), with the Lua they generate in
`examples/out/`. Each also comes as a picture with every widget's id on it
(`*.ids.png`).

**Settings** (`settings.layout.json`): a settings window with tabs, check
boxes, a text box, a slider, a dropdown and buttons.
[With ids](examples/out/Settings.ids.png)

![The settings example](examples/out/Settings.png)

**Deals** (`deals.layout.json`): a sortable Table of items with prices, a
ScrollList, a Custom frame the addon draws a graph into, and Money.
[With ids](examples/out/Deals.ids.png)

![The deals example](examples/out/Deals.png)

**AH tab** (`ah-tab.layout.json`): a tab added to the game's auction house,
with a list, a button, a resize grip and a status line next to the tabs.
[With ids](examples/out/AHTab.ids.png)

![The auction house tab example](examples/out/AHTab.png)

## Layouts

A layout is a JSON file (`<name>.layout.json`): a tree of widgets under one
root, each placed with the game's anchors (`SetPoint`). The widget types are
Window, Frame, Button, CheckButton, EditBox, Text, Texture, ScrollList,
Slider, StatusBar, Tabs, Dropdown, Table (columns, sortable headings),
Money (copper as gold, silver, copper), Custom (a frame your addon draws
into: graphs, buttons made at run time), ItemSlot (the game's item button:
empty-slot texture, icon, quality border, stack count) and ItemGrid (a bag of
them that scrolls), and for the game's own windows
GameFrame, ResizeGrip and GameTab. Their properties, defaults and scripts
are in the catalog (`CATALOG` in the core, `catalog()` over MCP).

A few rules worth knowing:

- Offsets are the game's: x to the right, y **up**.
- No anchors: the widget is centred in its parent. Two anchors on opposite
  sides stretch it.
- A Text without a width is as wide as its text.
- Each anchor point fixes what it names, as in the game: TOPLEFT + RIGHT
  keeps the top where TOPLEFT puts it and takes the height from the size
  or the text.
- A Tabs widget's pages are its child Frames, in order; a page without
  anchors fills the area under the tab row (`tabHeight`, default 24).
- Dropdown items are texts, or `value=Text`.

See `examples/settings.layout.json` and what it gives in `examples/out/`.

## Changing the game's own windows

A layout can add to one of the game's windows: the auction house, the
character window, the mailbox, the merchant, ... (the game-frame catalog,
`game_frames` over MCP, lists them with their sizes, tabs and regions).
Its root is a **GameFrame**, a stand-in drawn plainly with a hatched edge;
what you put in it is added to the game's window once that exists:

- a **ResizeGrip** makes the window resizable (never smaller than the
  game made it; the size can be kept in a SavedVariables table);
- a **GameTab** adds a tab after the window's own tabs; its child Frame is
  its page, filling the window's content area. Choosing it hides the game's
  content; choosing a game tab brings it back. On the auction house it
  shares LibAHTab with Auctionator and AH Broadcast when that's loaded;
- any widget can anchor to the window or to one of its **regions**
  (`lastTab`, `content`, `closeButton`, `titleBar`, `below`).

In the editor, drag a window from "Game frames" onto a new layout. See
`examples/ah-tab.layout.json` (a tab, a page with a list and a button, a
grip and a status line on the auction house) and `examples/out/AHTab.*`.
The generated Create waits for the window's Blizzard addon to load
(`ns.Layouts.AHTab.Create()` can run at your addon's start).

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
filled in `OnRowUpdate`; item rows with icon, quality colour and value); a
Table does the same under headings that sort (`f.deals:SetData(items)`,
cells by column key, kinds text, icon, money and item; `OnRowClick`,
`OnRowEnter` for tooltips, `OnSortChanged`); an ItemSlot has
`:SetItem(item, count, quality)` and an ItemGrid `:SetData(items, empty)`
(`OnSlotClick`, `OnSlotEnter`, `OnSlotDragStart`, `OnSlotDragStop`); a Money has `:SetMoney(copper)`;
a Custom calls your `builder` handler with its frame; layouts can have
named states (which widgets show, which texts change), switched with
`f:SetState(name)` and drawn with the canvas's state picker; dropdowns open a menu (`:SetValue`, `:GetValue`,
`:SetItems`). The code is Lua 5.1 and sets no globals except the frame
names you give.

## Working on the core

```sh
cd packages/core
npm run build       # the font data, then tsc into dist/
npm test            # Vitest; the Lua tests need lua5.1 and luac5.1
npm run examples    # renders and generates examples/*.layout.json into examples/out
node scripts/render.mjs <layout.json> <out.png> [scale] [ids] [noguides]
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
white for Highlight, grey for Disable); a name the designer doesn't know is
a warning and is drawn as its name suggests. Marcellus is a little narrower
than the game's Friz Quadrata (about 6% on ordinary text, up to 30% on
digits), so leave some room, mostly for numbers. Drawn text shows the
game's `|cff…|r` colours and `|T…|t` textures (coins and sort arrows drawn,
others as a small box); glyphs the font lacks are drawn as boxes.

## Development: asking the game

The designer's assumptions about the game (window sizes, tabs, templates,
fonts and text widths, what exists on this client) can be checked in the
game with **Oracle** (`addon/Oracle`), a small addon for this project's
own development, never published. It answers a fixed set of questions
(frame, template, font, global, atlas, texture, object, layout, screenshot) and runs no Lua
sent to it; the answers hold no character, account, guild or realm names.

Link it into the game once, then restart the game (the game reads an
addon's TOC only at start):

```sh
ln -s <repo>/addon/Oracle "<WoW>/Interface/AddOns/Oracle"
```

Tell the designer where the game is: `"wowFolder": "<WoW folder>"` in the
project's `designer.json` (the folder holding `WTF/`, or its parent with
`_forever_/`), or the `WOW_FOLDER` environment variable. It reads only
`WTF/Account/*/SavedVariables/Oracle.lua`, the newest one.

The loop, over MCP:

1. `oracle_ask` writes questions into `addon/Oracle/Questions.lua` (or a
   ready-made set from `addon/questions/`: `gameFrames`, `fonts`,
   `templates`, `globals`, `itemSlots`); `oracle_check_layout(name)` writes the layout's
   generated Lua into `Previews.lua` and asks Oracle to build and measure it.
2. In the game: `/reload`. Oracle answers after loading (out of combat;
   chat says "answered N questions"). `/oracle` shows what's waiting and
   the last run.
3. `/reload` again (or Save in `/oracle`): the game writes the answers.
4. `oracle_answers` reads them: fonts come with the game's text widths
   beside the designer's; `oracle_check_layout(name)` again lists the
   widgets more than 1 unit off from `computeRects`.

`GET /api/oracle` shows the questions waiting and the last answers. Tests:
`lua5.1 addon/test/oracle_test.lua` runs the addon against a copy of the
frame mock; the server's `test/oracle.test.ts` covers the rest.

## License

MIT, see `LICENSE`. The bundled font Marcellus is under the SIL Open Font License 1.1 (`packages/core/fonts/OFL.txt`). The Lua the designer generates belongs to whoever designed the layout.
