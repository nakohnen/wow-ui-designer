// The widget types, to drag onto the canvas (or onto a tree row) to add one.
import { CATALOG, type WidgetType } from "@wow-ui-designer/core";
import { WIDGET_MIME } from "./Canvas";

export function Palette() {
  const types = Object.keys(CATALOG) as WidgetType[];
  return (
    <div className="palette" data-testid="palette">
      {types
        .filter((t) => t !== "Window")
        .map((t) => (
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
    </div>
  );
}
