// The tree: selecting, renaming inline, and drag to reparent or reorder.
import { describe, expect, it } from "vitest";
import { act, createEvent, fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Tree } from "../src/components/Tree";
import { renderWith, setup } from "./helpers";

/** A DataTransfer good enough for jsdom. */
function dataTransfer() {
  const data: Record<string, string> = {};
  return {
    data,
    setData: (k: string, v: string) => (data[k] = v),
    getData: (k: string) => data[k] ?? "",
    get types() {
      return Object.keys(data);
    },
    effectAllowed: "all",
    dropEffect: "none",
  };
}

// jsdom has no layout: rows are 0 high, so the pointer's place within a row
// is decided by mocking the row's box.
function rowBox(el: Element, top = 100, height = 20) {
  el.getBoundingClientRect = () => ({ top, height, bottom: top + height, left: 0, right: 200, width: 200, x: 0, y: top, toJSON() {} });
}

// jsdom's drag events don't carry clientY, so it's set on the event by hand.
function dragAt(kind: "dragOver" | "drop", el: Element, dt: unknown, clientY: number) {
  const ev = createEvent[kind](el, { dataTransfer: dt });
  Object.defineProperty(ev, "clientY", { value: clientY });
  fireEvent(el, ev);
}

describe("tree", () => {
  it("shows the hierarchy and selects on click", async () => {
    const { store } = await setup();
    renderWith(store, <Tree />);
    const rows = screen.getAllByTestId(/^tree-/).map((r) => r.dataset.testid);
    expect(rows).toEqual(["tree-window", "tree-save", "tree-box", "tree-label"]);
    await userEvent.click(screen.getByTestId("tree-box"));
    expect(store.getState().selection).toBe("box");
  });

  it("renames inline on double-click", async () => {
    const { store, sent } = await setup();
    renderWith(store, <Tree />);
    await userEvent.dblClick(screen.getByTestId("tree-save"));
    const input = screen.getByLabelText("New id");
    await userEvent.clear(input);
    await userEvent.type(input, "okButton{Enter}");
    await act(() => store.settled());
    expect(sent).toEqual([[{ op: "rename", id: "save", to: "okButton" }]]);
  });

  it("dropping a row in the middle of a container reparents it", async () => {
    const { store, sent } = await setup();
    renderWith(store, <Tree />);
    const dt = dataTransfer();
    fireEvent.dragStart(screen.getByTestId("tree-save"), { dataTransfer: dt });
    const box = screen.getByTestId("tree-box");
    rowBox(box);
    dragAt("dragOver", box, dt, 110);
    expect(box.className).toContain("drop-inside");
    dragAt("drop", box, dt, 110);
    await act(() => store.settled());
    expect(sent).toEqual([[{ op: "reparent", id: "save", parent: "box", index: 1 }]]);
  });

  it("dropping on the lower edge of a sibling reorders", async () => {
    const { store, sent } = await setup();
    renderWith(store, <Tree />);
    const dt = dataTransfer();
    fireEvent.dragStart(screen.getByTestId("tree-save"), { dataTransfer: dt });
    const box = screen.getByTestId("tree-box");
    rowBox(box);
    dragAt("drop", box, dt, 119);
    await act(() => store.settled());
    expect(sent).toEqual([[{ op: "reorder", id: "save", index: 1 }]]);
  });

  it("dropping a palette widget on a container adds it there", async () => {
    const { store, sent } = await setup();
    renderWith(store, <Tree />);
    const dt = dataTransfer();
    dt.setData("application/x-wow-widget", "CheckButton");
    const box = screen.getByTestId("tree-box");
    rowBox(box);
    dragAt("drop", box, dt, 110);
    await act(() => store.settled());
    expect(sent[0][0]).toMatchObject({ op: "add", widget: { id: "checkButton1", type: "CheckButton", parent: "box" } });
    expect(store.getState().selection).toBe("checkButton1");
  });
});
