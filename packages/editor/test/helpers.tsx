// A store over a fake server that records what the editor sends.
import { render } from "@testing-library/react";
import { applyOps, newLayout, type Layout, type Op } from "@wow-ui-designer/core";
import type { Api } from "../src/api";
import { EditorStore } from "../src/store";
import { StoreContext } from "../src/context";

export function fakeApi(layouts: Record<string, Layout>) {
  const sent: Op[][] = [];
  const api: Api = {
    async listLayouts() {
      return Object.keys(layouts).sort();
    },
    async getLayout(name) {
      return structuredClone(layouts[name]);
    },
    async putLayout(name, layout) {
      layouts[name] = structuredClone(layout);
    },
    async deleteLayout(name) {
      delete layouts[name];
    },
    async postOps(name, ops) {
      sent.push(ops);
      layouts[name] = applyOps(layouts[name], ops).layout;
      return { ok: true };
    },
    async generate() {
      return { paths: [], raw: null };
    },
  };
  return { api, sent, layouts };
}

/** A layout with a window, a button and a frame holding a text. */
export function sampleLayout(): Layout {
  let l = newLayout("Main");
  l = applyOps(l, [
    {
      op: "add",
      widget: {
        id: "save",
        type: "Button",
        parent: l.root,
        anchors: [{ point: "TOPLEFT", relativeTo: "$parent", relativePoint: "TOPLEFT", x: 20, y: -40 }],
        size: { w: 100, h: 22 },
        props: {},
        scripts: {},
      },
    },
    {
      op: "add",
      widget: { id: "box", type: "Frame", parent: l.root, anchors: [{ point: "BOTTOM", x: 0, y: 20 }], size: { w: 200, h: 100 }, props: {}, scripts: {} },
    },
    { op: "add", widget: { id: "label", type: "Text", parent: "box", anchors: [], props: {}, scripts: {} } },
  ]).layout;
  return l;
}

export async function setup(layout = sampleLayout()) {
  const f = fakeApi({ [layout.name]: layout });
  const store = new EditorStore(f.api);
  await store.init(layout.name);
  return { store, ...f };
}

export function renderWith(store: EditorStore, ui: React.ReactElement) {
  return render(<StoreContext.Provider value={store}>{ui}</StoreContext.Provider>);
}
