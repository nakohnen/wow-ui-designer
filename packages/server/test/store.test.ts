import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ProjectStore } from "../src/store.js";
import { tempProject } from "./helpers.js";

describe("ProjectStore", () => {
  it("creates a layout file and lists it", () => {
    const dir = tempProject();
    const store = new ProjectStore(dir);
    const s = store.create("MainWindow", { addon: "MyAddon", w: 500 });
    expect(s.layout.name).toBe("MainWindow");
    expect(s.layout.addon).toBe("MyAddon");
    expect(s.layout.widgets[s.layout.root].size?.w).toBe(500);
    expect(fs.existsSync(path.join(dir, "MainWindow.layout.json"))).toBe(true);
    expect(store.list()).toEqual([{ name: "MainWindow", addon: "MyAddon", widgets: 1 }]);
    // No temporary files are left behind by the atomic write.
    expect(fs.readdirSync(dir).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });

  it("refuses names that aren't Lua identifiers (no paths)", () => {
    const store = new ProjectStore(tempProject());
    for (const bad of ["../evil", "a/b", "1abc", "end", "", "a.b", "..", "x".repeat(65)]) {
      expect(() => store.create(bad)).toThrow(/not a valid layout name/);
    }
    expect(() => store.create("Fine_Name2")).not.toThrow();
  });

  it("applies ops, keeps undo and redo, and fails all-or-nothing", () => {
    const store = new ProjectStore(tempProject());
    const { layout } = store.create("W");
    const add = { op: "add" as const, widget: { id: "okButton", type: "Button" as const, parent: layout.root, anchors: [], props: { text: "OK" }, scripts: {} } };
    const s1 = store.applyOps("W", [add], "mcp");
    expect(s1.layout.widgets.okButton).toBeDefined();
    expect(s1.canUndo).toBe(true);

    // A bad op in the middle: nothing changes.
    expect(() => store.applyOps("W", [{ op: "setProps", id: "okButton", props: { text: "Yes" } }, { op: "remove", id: "nope" }])).toThrow(/none of them/);
    expect(store.get("W").layout.widgets.okButton.props.text).toBe("OK");

    const u = store.undo("W");
    expect(u.layout.widgets.okButton).toBeUndefined();
    expect(u.canRedo).toBe(true);
    const r = store.redo("W");
    expect(r.layout.widgets.okButton).toBeDefined();
    expect(() => store.redo("W")).toThrow(/Nothing to redo/);
  });

  it("emits a change for each edit, with who made it", () => {
    const store = new ProjectStore(tempProject());
    const seen: string[] = [];
    store.on("change", (e) => seen.push(`${e.name}:${e.by}:${e.layout ? "layout" : "null"}`));
    store.create("W", {}, "mcp");
    store.applyOps("W", [{ op: "setLayout", set: { addon: "X" } }], "editor");
    store.delete("W", "editor");
    expect(seen).toEqual(["W:mcp:layout", "W:editor:layout", "W:editor:null"]);
  });

  it("says which layouts exist when one is missing", () => {
    const store = new ProjectStore(tempProject());
    store.create("Alpha");
    expect(() => store.get("Beta")).toThrow(/no layout named "Beta".*Alpha/);
  });

  it("validates files on load and reports broken ones in the list", () => {
    const dir = tempProject();
    const store = new ProjectStore(dir);
    store.create("Good");
    fs.writeFileSync(path.join(dir, "Broken.layout.json"), "{ not json");
    fs.writeFileSync(path.join(dir, "Odd.layout.json"), JSON.stringify({ version: 1, root: "x", widgets: { x: { type: "Spaceship" } } }));
    const list = store.list();
    expect(list.find((l) => l.name === "Good")?.widgets).toBe(1);
    expect(list.find((l) => l.name === "Broken")?.error).toMatch(/not valid JSON/);
    expect(list.find((l) => l.name === "Odd")?.error).toMatch(/unknown type "Spaceship"/);
    expect(() => store.get("Odd")).toThrow(/not a valid layout/);
  });

  it("notices changes another process made to the file", () => {
    const dir = tempProject();
    const store = new ProjectStore(dir);
    store.create("W");
    store.applyOps("W", [{ op: "setLayout", set: { addon: "A" } }]);
    const file = path.join(dir, "W.layout.json");
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    data.addon = "FromOutside";
    fs.writeFileSync(file, JSON.stringify(data));
    const events: string[] = [];
    store.on("change", (e) => events.push(e.by));
    const s = store.get("W");
    expect(s.layout.addon).toBe("FromOutside");
    expect(s.canUndo).toBe(false); // the old history doesn't fit any more
    expect(events).toEqual(["file"]);
  });

  it("renames a layout through setLayout", () => {
    const dir = tempProject();
    const store = new ProjectStore(dir);
    store.create("Old");
    store.applyOps("Old", [{ op: "setLayout", set: { name: "New" } }]);
    expect(fs.existsSync(path.join(dir, "Old.layout.json"))).toBe(false);
    expect(store.get("New").layout.name).toBe("New");
    expect(() => store.applyOps("New", [{ op: "setLayout", set: { name: "../x" } }])).toThrow(/Lua identifier/);
  });

  it("generates Lua into the output folder and never overwrites handler code", () => {
    const root = tempProject();
    const dir = path.join(root, "designs");
    const store = new ProjectStore(dir);
    store.setConfig({ output: "../MyAddon/UI" });
    const { layout } = store.create("W");
    store.applyOps("W", [
      { op: "add", widget: { id: "saveButton", type: "Button", parent: layout.root, anchors: [], props: {}, scripts: {} } },
      { op: "setScript", id: "saveButton", script: "OnClick", binding: { handler: "OnSaveClick" } },
    ]);
    const out = path.join(root, "MyAddon/UI");
    const r1 = store.generate("W", { write: true });
    expect(r1.outputDir).toBe(out);
    expect(r1.files.map((f) => f.status)).toEqual(["written", "written"]);
    const handlersFile = r1.files[1].path;
    expect(path.dirname(handlersFile)).toBe(out);
    expect(fs.readFileSync(path.join(out, "W.lua"), "utf8")).toContain("Generated by WoW UI Designer");
    expect(fs.readFileSync(handlersFile, "utf8")).toContain("OnSaveClick");

    // The author writes code in the handler, then a new handler is bound.
    const mine = fs.readFileSync(handlersFile, "utf8").replace(/(function [^\n]*OnSaveClick[^\n]*\n)/, "$1  print('saved by hand')\n");
    expect(mine).toContain("saved by hand");
    fs.writeFileSync(handlersFile, mine);
    store.applyOps("W", [{ op: "setScript", id: "saveButton", script: "OnEnter", binding: { handler: "OnSaveEnter" } }]);
    const r2 = store.generate("W", { write: true });
    const after = fs.readFileSync(handlersFile, "utf8");
    expect(after.startsWith(mine.replace(/\s+$/, ""))).toBe(true);
    expect(after).toContain("saved by hand");
    expect(after).toContain("OnSaveEnter");
    expect(r2.files[1].status).toBe("written");

    // Again with nothing new: the handlers file stays as it is.
    const r3 = store.generate("W", { write: true });
    expect(r3.files[1].status).toBe("unchanged");
    expect(fs.readFileSync(handlersFile, "utf8")).toBe(after);
  });

  it("only shows the Lua when write is false", () => {
    const dir = tempProject();
    const store = new ProjectStore(dir);
    store.create("W");
    const r = store.generate("W");
    expect(r.files.every((f) => f.status === "not written")).toBe(true);
    expect(fs.existsSync(path.join(dir, "W.lua"))).toBe(false);
    expect(r.files[0].text.length).toBeGreaterThan(0);
  });

  it("refuses to generate a layout with errors, listing them", () => {
    const store = new ProjectStore(tempProject());
    const { layout } = store.create("W");
    store.put("W", {
      ...layout,
      widgets: {
        ...layout.widgets,
        [layout.root]: { ...layout.widgets[layout.root], children: ["t"] },
        t: { id: "t", type: "Text", parent: layout.root, children: [], anchors: [{ point: "TOP", relativeTo: "ghost" }], props: {}, scripts: {} },
      },
    });
    expect(() => store.generate("W", { write: true })).toThrow(/error\(s\)[\s\S]*\[t\]/);
  });
});
