// Layout states: named sets of shown widgets and prop overrides. The drawing
// applies one to a copy of the layout; the generated Lua's f:SetState(name)
// does the same in the game.

import type { Layout, LayoutState } from "./types.js";

/** The props a state may override (what f:SetState can change in the game). */
export const STATE_PROPS = ["text", "title", "disabled", "checked", "selected", "money", "hidden"];

export function findState(layout: Layout, name: string | undefined): LayoutState | undefined {
  if (!name) return undefined;
  return (layout.states ?? []).find((s) => s.name === name);
}

/** The widgets some state's `show` names: each is shown only in the states that name it. */
export function stateControlled(layout: Layout): Set<string> {
  const out = new Set<string>();
  for (const s of layout.states ?? []) for (const id of s.show ?? []) out.add(id);
  return out;
}

/** Whether a widget shows in a state (undefined: the state doesn't decide; its own hidden prop does). */
export function shownInState(layout: Layout, state: LayoutState, id: string, controlled = stateControlled(layout)): boolean | undefined {
  if ((state.hide ?? []).includes(id)) return false;
  if ((state.show ?? []).includes(id)) return true;
  if (controlled.has(id)) return false;
  return undefined;
}

/** A copy of the layout as it looks in a state (hidden props and overrides set); the layout itself if there's no such state. */
export function applyState(layout: Layout, name: string | undefined): Layout {
  const state = findState(layout, name);
  if (!state) return layout;
  const controlled = stateControlled(layout);
  const widgets: Layout["widgets"] = {};
  for (const [id, w] of Object.entries(layout.widgets)) {
    const shown = shownInState(layout, state, id, controlled);
    const over = state.props?.[id];
    if (shown === undefined && !over) {
      widgets[id] = w;
      continue;
    }
    const props = { ...w.props, ...(over ?? {}) };
    if (shown !== undefined) props.hidden = !shown;
    widgets[id] = { ...w, props };
  }
  return { ...layout, widgets };
}
