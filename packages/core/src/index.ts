// WoW UI Designer's core: the layout model, the widget catalog, the anchor
// maths, the operations, the drawing (SVG) and the Lua generator. No DOM,
// no Node: it runs in the browser and in Node. The PNG renderer is Node
// only, in "@wow-ui-designer/core/png".

export * from "./types.js";
export { CATALOG, WIDGET_TYPES, TEMPLATES, TAB_ROW_HEIGHT, SCROLLBAR_WIDTH, prop, propSpec, isRegion } from "./catalog.js";
export { newLayout, newId, isIdentifier, treeOrder, subtree, isUnder, POINTS, DEFAULT_SCREEN, screenOf } from "./model.js";
export { validate } from "./validate.js";
export { computeRects, computeRectsDetailed, pointOf, type RectDetails } from "./rects.js";
export { applyOp, applyOps, OpError } from "./ops.js";
export { hitTest, drawnWidgets } from "./hit.js";
export { renderSVG, fontFaceCSS, tabRects, checkLabelRect, dropdownItems, type SvgOptions } from "./svg.js";
export { generateLua, boundHandlers, handlersTableName, globalNameOf } from "./lua.js";
export { FONTS, FONT_NAMES, FONT_FAMILY, FONT_BASE64, measureText, type FontStyle } from "./font.js";
