// The one place the server imports the core from, so the rest of the server
// (and the tests) see a single set of functions.
export {
  CATALOG,
  newLayout,
  validate,
  computeRects,
  applyOps,
  renderSVG,
  generateLua,
  newId,
  GAME_FRAMES,
  GAME_FRAME_NAMES,
} from "@wow-ui-designer/core";
export type {
  Layout,
  Widget,
  WidgetType,
  Op,
  Issue,
  Rect,
  Anchor,
  ScriptName,
  RenderOptions,
  GeneratedLua,
  WidgetSpec,
  GameFrameSpec,
} from "@wow-ui-designer/core";

// The PNG renderer pulls in a native module, so it's loaded only when a
// picture is asked for.
export async function renderPNG(
  layout: import("@wow-ui-designer/core").Layout,
  opts?: import("@wow-ui-designer/core").RenderOptions,
): Promise<Uint8Array> {
  const png = await import("@wow-ui-designer/core/png");
  return png.renderPNG(layout, opts);
}
