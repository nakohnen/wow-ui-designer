// The palette: widget types to drag onto the canvas (or onto a tree row) to
// add one, and the game's own windows: dropped on a fresh layout one turns
// it into a layout on that window; dropped elsewhere it's added as a
// stand-in to anchor to.
import { CATALOG, GAME_FRAMES, type WidgetType } from "@wow-ui-designer/core";
import { GAME_FRAME_MIME, WIDGET_MIME } from "./Canvas";

export function Palette() {
  const types = (Object.keys(CATALOG) as WidgetType[]).filter((t) => t !== "Window" && t !== "GameFrame");
  return (
    <div className="palette" data-testid="palette">
      {types.map((t) => (
        <div
          key={t}
          className="palette-item"
          draggable
          data-type={t}
          title={CATALOG[t].description}
          onDragStart={(e) => {
            e.dataTransfer.setData(WIDGET_MIME, t);
            e.dataTransfer.setData("text/plain", t);
            e.dataTransfer.effectAllowed = "copy";
          }}
        >
          {t}
        </div>
      ))}
      <div className="palette-heading" title="The game's own windows: add a resize grip, a tab or buttons to them">
        Game frames
      </div>
      {Object.values(GAME_FRAMES).map((g) => (
        <div
          key={g.name}
          className="palette-item game"
          draggable
          data-game-frame={g.name}
          title={`${g.description}${g.addon ? ` (made by ${g.addon} when it first opens)` : ""}. Drop it on a new layout to change this window, or anywhere to anchor to it.`}
          onDragStart={(e) => {
            e.dataTransfer.setData(GAME_FRAME_MIME, g.name);
            e.dataTransfer.setData("text/plain", g.name);
            e.dataTransfer.effectAllowed = "copy";
          }}
        >
          {g.name}
        </div>
      ))}
    </div>
  );
}
