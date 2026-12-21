// Tables, Money and Custom widgets in the editor: the palette offers them and
// the inspector edits a Table's columns.
import { describe, expect, it } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import { applyOps, newLayout } from "@wow-ui-designer/core";
import { Inspector } from "../src/components/Inspector";
import { Palette } from "../src/components/Palette";
import { renderWith, setup } from "./helpers";

function withTable() {
  let l = newLayout("Main");
  l = applyOps(l, [
    {
      op: "add",
      widget: {
        id: "deals",
        type: "Table",
        parent: "window",
        anchors: [],
        props: { columns: [{ key: "item", title: "Item", kind: "item" }, { key: "price", title: "Price", width: 100, kind: "money", sample: ["5"] }] },
        scripts: {},
      },
    },
  ]).layout;
  return l;
}

/** The columns the last setProps sent. */
function sentColumns(sent: unknown[][]): { key: string }[] {
  const op = sent.at(-1)![0] as { props: { columns: { key: string }[] } };
  return op.props.columns;
}

describe("tables in the editor", () => {
  it("the palette has Table, Money and Custom", async () => {
    const s = await setup();
    const { container } = renderWith(s.store, <Palette />);
    for (const t of ["Table", "Money", "Custom"]) expect(container.querySelector(`.palette-item[data-type="${t}"]`)).not.toBeNull();
  });

  it("edits a Table's columns: a field, the kind, a new column, a removal; samples stay", async () => {
    const s = await setup(withTable());
    act(() => s.store.select("deals"));
    renderWith(s.store, <Inspector />);
    expect(screen.getByTestId("column-2")).toBeInTheDocument();

    const title = screen.getByLabelText("column 1 title");
    fireEvent.change(title, { target: { value: "Name" } });
    fireEvent.blur(title);
    await act(() => s.store.settled());
    expect(s.sent.at(-1)).toEqual([
      { op: "setProps", id: "deals", props: { columns: [{ key: "item", title: "Name", kind: "item" }, { key: "price", title: "Price", width: 100, kind: "money", sample: ["5"] }] } },
    ]);

    fireEvent.change(screen.getByLabelText("column 2 kind"), { target: { value: "text" } });
    await act(() => s.store.settled());
    expect(sentColumns(s.sent)[1]).toEqual({ key: "price", title: "Price", width: 100, sample: ["5"] });

    fireEvent.click(screen.getByText("Add column"));
    await act(() => s.store.settled());
    expect(sentColumns(s.sent).map((c) => c.key)).toEqual(["item", "price", "col3"]);

    fireEvent.click(screen.getByLabelText("Remove column 1"));
    await act(() => s.store.settled());
    expect(sentColumns(s.sent).map((c) => c.key)).toEqual(["price", "col3"]);
  });

  it("refuses a key that isn't a Lua identifier or is taken", async () => {
    const s = await setup(withTable());
    act(() => s.store.select("deals"));
    renderWith(s.store, <Inspector />);
    const key = screen.getByLabelText("column 2 key");
    fireEvent.change(key, { target: { value: "item" } });
    expect(key.className).toBe("invalid");
    fireEvent.blur(key);
    await act(() => s.store.settled());
    expect(s.sent).toEqual([]);
  });
});
