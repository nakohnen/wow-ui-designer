// WoW UI Designer's core: the layout model, the widget catalog, the anchor
// maths, the operations, the drawing (SVG) and the Lua generator. No DOM,
// no Node: it runs in the browser and in Node. The PNG renderer is Node
// only, in "@wow-ui-designer/core/png".

export * from "./types.js";
export { CATALOG, WIDGET_TYPES, TEMPLATES, TAB_ROW_HEIGHT, SCROLLBAR_WIDTH, GRIP_SIZE, prop, propSpec, isRegion, isTextLike, defaultSizeOf, tabRowHeight,
  tableColumns, DEFAULT_COLUMNS, COLUMN_KINDS, ROW_STYLES, JUSTIFY_H, BAR_ROOM, TABLE_HEADER_HEIGHT, ITEM_SLOT_SIZE, ITEM_SLOT_SPACING, EMPTY_SLOT_TEXTURE, type ColumnInfo } from "./catalog.js";
export { newLayout, newId, isIdentifier, treeOrder, subtree, isUnder, POINTS, DEFAULT_SCREEN, screenOf, placeParent, anchorTarget } from "./model.js";
export { GAME_FRAMES, GAME_FRAME_NAMES, GAME_TAB, gameFrameSpec, gameTabRects, regionRect, contentRect, tabSystemTakesTabs } from "./gameFrames.js";
export { gameInfo, gameFrameOf, gameTabsOf, selectedGameTab, type GameInfo } from "./gameInfo.js";
export { validate } from "./validate.js";
export { computeRects, computeRectsDetailed, pointOf, anchorTargetRect, shownText, type RectDetails } from "./rects.js";
export { tableGeometry, placeColumns, sampleCell, rowIconSize, barRoom, sampleRowCount, type TableGeometry, type ColumnPlace } from "./table.js";
export { itemGridGeometry, itemSlotSize, itemSlotSpacing, emptySlotLabel, parseSlotSample, ARROW_DIRS, SAMPLE_SLOT_ITEMS, type ItemGridGeometry, type SlotMarks } from "./itemGrid.js";
export { applyState, findState, stateControlled, shownInState, STATE_PROPS } from "./states.js";
export { formatMoney, moneyText, qualityColor, parseItemSample, QUALITY_COLORS, COIN_COLORS, type MoneyStyle } from "./money.js";
export { applyOp, applyOps, OpError } from "./ops.js";
export { hitTest, drawnWidgets } from "./hit.js";
export { renderSVG, fontFaceCSS, tabRects, checkLabelRect, dropdownItems, SORT_ARROW_UP, SORT_ARROW_DOWN, type SvgOptions } from "./svg.js";
export { generateLua, boundHandlers, handlersTableName, globalNameOf } from "./lua.js";
export { FONTS, FONT_NAMES, FONT_FAMILY, FONT_BASE64, measureText, isKnownFont, parseRich, plainText, type FontStyle } from "./font.js";
