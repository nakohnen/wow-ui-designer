# Examples

Each `*.layout.json` here is rendered and generated into `out/` with
`npm run examples` (in `packages/core`): a picture (`<Name>.png`), the same
picture with every widget's id on it (`<Name>.ids.png`), the generated
`<Name>.lua` and the handler stubs `<Name>Handlers.lua`.

## Settings (`settings.layout.json`)

A settings window: tabs, check boxes, a text box, a slider, a dropdown, a
status line and buttons.

![Settings](out/Settings.png)

![Settings with ids](out/Settings.ids.png)

## Deals (`deals.layout.json`)

A sortable Table of items (icon, quality colour, seller, quantity, price), a
ScrollList beside it, a Custom frame the addon draws a price graph into, and
Money.

![Deals](out/Deals.png)

![Deals with ids](out/Deals.ids.png)

## AH tab (`ah-tab.layout.json`)

A tab added to the game's auction house after its own tabs: a page with a
list and a button, a resize grip on the window and a status line next to
the tabs.

![AH tab](out/AHTab.png)

![AH tab with ids](out/AHTab.ids.png)
