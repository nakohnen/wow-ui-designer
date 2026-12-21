// The inspector turns edits into one op each.
import { describe, expect, it } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Inspector } from "../src/components/Inspector";
import { renderWith, setup } from "./helpers";

async function open(id: string) {
  const s = await setup();
  act(() => s.store.select(id));
  renderWith(s.store, <Inspector />);
  return s;
}

describe("inspector", () => {
  it("shows the catalog's props with fitting controls", async () => {
    await open("save");
    expect(screen.getByLabelText("text")).toHaveAttribute("type", "text");
    await open("label");
    expect(screen.getAllByLabelText("font").at(-1)!.tagName).toBe("SELECT");
  });

  it("a text prop commits on Enter as setProps", async () => {
    const { store, sent } = await open("save");
    const input = screen.getByLabelText("text");
    await userEvent.clear(input);
    await userEvent.type(input, "Save{Enter}");
    await act(() => store.settled());
    expect(sent).toEqual([[{ op: "setProps", id: "save", props: { text: "Save" } }]]);
  });

  it("anchor fields update the anchors", async () => {
    const { store, sent } = await open("save");
    const y = screen.getByLabelText("Anchor 1 y");
    await userEvent.clear(y);
    await userEvent.type(y, "-50{Enter}");
    fireEvent.change(screen.getByLabelText("Anchor 1 relative to"), { target: { value: "box" } });
    await act(() => store.settled());
    expect(sent[0]).toEqual([
      { op: "update", id: "save", set: { anchors: [{ point: "TOPLEFT", relativeTo: "$parent", relativePoint: "TOPLEFT", x: 20, y: -50 }] } },
    ]);
    expect((sent[1][0] as any).set.anchors[0].relativeTo).toBe("box");
  });

  it("the anchor target list leaves out the widget itself", async () => {
    await open("box");
    const opts = Array.from((screen.getByLabelText("Anchor 1 relative to") as HTMLSelectElement).options).map((o) => o.value);
    expect(opts).toContain("$parent");
    expect(opts).toContain("save");
    expect(opts).not.toContain("box");
    expect(opts).not.toContain("label");
  });

  it("adds and removes anchors", async () => {
    const { store, sent } = await open("save");
    await userEvent.click(screen.getByRole("button", { name: "Remove anchor 1" }));
    await act(() => store.settled());
    expect(sent[0]).toEqual([{ op: "update", id: "save", set: { anchors: [] } }]);
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await act(() => store.settled());
    expect((sent[1][0] as any).set.anchors).toHaveLength(1);
  });

  it("size: an empty field removes the side", async () => {
    const { store, sent } = await open("save");
    const w = screen.getByLabelText("Width");
    await userEvent.clear(w);
    await userEvent.type(w, "140{Enter}");
    const h = screen.getByLabelText("Height");
    await userEvent.clear(h);
    await userEvent.tab();
    await act(() => store.settled());
    expect(sent).toEqual([
      [{ op: "update", id: "save", set: { size: { w: 140, h: 22 } } }],
      [{ op: "update", id: "save", set: { size: { w: 140 } } }],
    ]);
  });

  it("Bind suggests a handler name; existing handlers are offered for reuse", async () => {
    const { store, sent } = await open("save");
    await userEvent.click(screen.getByRole("button", { name: "Bind OnClick" }));
    await act(() => store.settled());
    expect(sent[0]).toEqual([{ op: "setScript", id: "save", script: "OnClick", binding: { handler: "OnSaveClick" } }]);
    expect(screen.getByLabelText("OnClick handler")).toHaveValue("OnSaveClick");
    expect(Array.from(document.querySelectorAll("#handler-names option")).map((o) => o.getAttribute("value"))).toEqual(["OnSaveClick"]);
    await userEvent.click(screen.getByRole("button", { name: "Unbind OnClick" }));
    await act(() => store.settled());
    expect(sent[1]).toEqual([{ op: "setScript", id: "save", script: "OnClick", binding: null }]);
  });

  it("a handler name that isn't a Lua identifier isn't sent", async () => {
    const { store, sent } = await open("save");
    await userEvent.type(screen.getByLabelText("OnEnter handler"), "bad name{Enter}");
    await act(() => store.settled());
    expect(sent).toEqual([]);
  });

  it("renaming through the id field selects the new id", async () => {
    const { store, sent } = await open("save");
    const id = screen.getByLabelText("Id");
    await userEvent.clear(id);
    await userEvent.type(id, "saveButton{Enter}");
    await act(() => store.settled());
    expect(sent).toEqual([[{ op: "rename", id: "save", to: "saveButton" }]]);
    expect(store.getState().selection).toBe("saveButton");
  });

  it("with nothing selected, edits the layout's settings", async () => {
    const { store, sent } = await open("");
    act(() => store.select(null));
    await userEvent.type(screen.getByLabelText("Addon"), "MyAddon{Enter}");
    await act(() => store.settled());
    expect(sent).toEqual([[{ op: "setLayout", set: { addon: "MyAddon" } }]]);
  });

  it("a set prop can go back to its default", async () => {
    const { store, sent } = await open("save");
    act(() => {
      store.commit([{ op: "setProps", id: "save", props: { text: "X" } }]);
    });
    await userEvent.click(screen.getByRole("button", { name: "Reset text" }));
    await act(() => store.settled());
    expect(sent[1]).toEqual([{ op: "setProps", id: "save", props: { text: null } }]);
  });
});
