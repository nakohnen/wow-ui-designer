// The store: undo and redo, and following changes pushed by the server.
import { describe, expect, it } from "vitest";
import { applyOps } from "@wow-ui-designer/core";
import { setup } from "./helpers";

describe("store", () => {
  it("applies at once, sends, and undo sends the inverse", async () => {
    const { store, sent, layouts } = await setup();
    store.commit([{ op: "setProps", id: "save", props: { text: "Save" } }]);
    expect(store.getState().layout!.widgets.save.props.text).toBe("Save");
    expect(store.getState().save.state).toBe("saving");
    await store.settled();
    expect(store.getState().save.state).toBe("saved");
    store.undo();
    await store.settled();
    expect(layouts.Main.widgets.save.props.text).toBeUndefined();
    expect(sent[1]).toEqual([{ op: "setProps", id: "save", props: { text: null } }]);
    store.redo();
    await store.settled();
    expect(layouts.Main.widgets.save.props.text).toBe("Save");
  });

  it("ignores its own changes coming back, follows others' and flashes them", async () => {
    const { store, layouts } = await setup();
    store.select("save");
    store.commit([{ op: "setProps", id: "save", props: { text: "Mine" } }]);
    await store.settled();
    store.receive({ type: "layout", name: "Main", layout: structuredClone(layouts.Main), by: "editor" });
    expect(store.getState().flash.ids).toEqual([]);
    const theirs = applyOps(layouts.Main, [{ op: "update", id: "box", set: { size: { w: 50, h: 50 } } }]).layout;
    store.receive({ type: "layout", name: "Main", layout: theirs, by: "mcp" });
    expect(store.getState().layout!.widgets.box.size).toEqual({ w: 50, h: 50 });
    expect(store.getState().flash.ids).toEqual(["box"]);
    expect(store.getState().selection).toBe("save");
    const gone = applyOps(theirs, [{ op: "remove", id: "save" }]).layout;
    store.receive({ type: "layout", name: "Main", layout: gone, by: "mcp" });
    expect(store.getState().selection).toBeNull();
  });

  it("a refused op changes nothing and says why", async () => {
    const { store, sent } = await setup();
    expect(store.commit([{ op: "rename", id: "save", to: "box" }])).toBe(false);
    expect(store.getState().notice).toMatch(/taken|exists|box/);
    expect(sent).toEqual([]);
  });

  it("a failed save shows the error and reloads the server's layout", async () => {
    const { store, api } = await setup();
    api.postOps = async () => {
      throw new Error("disk full");
    };
    store.commit([{ op: "setProps", id: "save", props: { text: "Lost" } }]);
    await store.settled();
    await new Promise((r) => setTimeout(r, 0));
    expect(store.getState().save).toEqual({ state: "error", message: "Not saved: disk full" });
    expect(store.getState().layout!.widgets.save.props.text).toBeUndefined();
  });
});
