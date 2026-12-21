// The right-hand panel: the selected widget's id, size, anchors, properties
// (from the catalog) and scripts; with nothing selected, the layout's own
// settings. Every edit becomes one operation.
import { CATALOG, COLUMN_KINDS, FONT_NAMES, GAME_FRAME_NAMES, JUSTIFY_H, gameInfo, type Anchor, type Layout, type Op, type PropSpec, type ScriptName, type Widget } from "@wow-ui-designer/core";
import { useStore } from "../context";
import { useEditor } from "../store";
import { POINTS, screenOf } from "../geometry";
import { existingHandlers, LUA_IDENT, subtree, suggestHandler } from "../editOps";
import { ColorField, type ColumnValue, ColumnsField, NumberField, SelectField, StringListField, TextField } from "./fields";

const FONTS = FONT_NAMES;
const JUSTIFY = JUSTIFY_H;

export function Inspector() {
  const store = useStore();
  const layout = useEditor(store, (s) => s.layout);
  const selection = useEditor(store, (s) => s.selection);
  if (!layout) return <div className="inspector" />;
  const w = selection ? layout.widgets[selection] : undefined;
  const commit = (ops: Op[], select?: string) => store.commit(ops, select);
  return (
    <div className="inspector" data-testid="inspector">
      {w ? <WidgetPanel layout={layout} w={w} commit={commit} /> : <LayoutPanel layout={layout} commit={commit} />}
    </div>
  );
}

type Commit = (ops: Op[], select?: string) => void;

function Row(props: { label: string; children: React.ReactNode; title?: string }) {
  return (
    <label className="row" title={props.title}>
      <span className="row-label">{props.label}</span>
      <span className="row-control">{props.children}</span>
    </label>
  );
}

function LayoutPanel({ layout, commit }: { layout: Layout; commit: Commit }) {
  // null removes an optional field (undefined would get lost on the way through JSON).
  const set = (s: Record<string, unknown>) => commit([{ op: "setLayout", set: s as never }]);
  const screen = screenOf(layout);
  return (
    <>
      <h3>Layout</h3>
      <Row label="Name">
        <span className="readonly">{layout.name}</span>
      </Row>
      <Row label="Addon" title="The addon's folder name, for comments and paths">
        <TextField label="Addon" value={layout.addon ?? ""} onCommit={(v) => set({ addon: v || null })} />
      </Row>
      <Row label="Handlers" title="The handlers table in the addon namespace">
        <TextField
          label="Handlers"
          value={layout.handlers ?? ""}
          placeholder={`${layout.name}Handlers`}
          validate={(v) => v === "" || LUA_IDENT.test(v)}
          onCommit={(v) => set({ handlers: v || null })}
        />
      </Row>
      <Row label="Screen">
        <NumberField label="Screen width" value={screen.w} onCommit={(v) => v && set({ screen: { ...screen, w: v } })} />
        <NumberField label="Screen height" value={screen.h} onCommit={(v) => v && set({ screen: { ...screen, h: v } })} />
      </Row>
      <p className="muted">Select a widget on the canvas or in the tree to edit it.</p>
    </>
  );
}

function WidgetPanel({ layout, w, commit }: { layout: Layout; w: Widget; commit: Commit }) {
  const spec = CATALOG[w.type];
  // null removes an optional field (globalName, size, editorHidden).
  const update = (set: Record<string, unknown>) => commit([{ op: "update", id: w.id, set: set as never }]);
  return (
    <>
      <h3>
        {w.type} <span className="muted">{spec?.description}</span>
      </h3>
      <Row label="Id">
        <TextField
          label="Id"
          value={w.id}
          validate={(v) => LUA_IDENT.test(v) && (v === w.id || !layout.widgets[v])}
          onCommit={(to) => commit([{ op: "rename", id: w.id, to }], to)}
        />
      </Row>
      <Row label="Global name" title="A global frame name, when the addon wants one">
        <TextField
          label="Global name"
          value={w.globalName ?? ""}
          validate={(v) => v === "" || LUA_IDENT.test(v)}
          onCommit={(v) => update({ globalName: v || null })}
        />
      </Row>
      <Row label="Hidden" title="Not drawn in the editor (still generated)">
        <input type="checkbox" aria-label="Hidden in the editor" checked={!!w.editorHidden} onChange={(e) => update({ editorHidden: e.target.checked || null })} />
      </Row>

      <h4>Size</h4>
      <Row label="Size">
        <NumberField
          label="Width"
          optional
          placeholder={String(spec?.defaultSize.w ?? "")}
          value={w.size?.w}
          onCommit={(v) => update({ size: cleanSize({ ...w.size, w: v ?? undefined }) })}
        />
        <NumberField
          label="Height"
          optional
          placeholder={String(spec?.defaultSize.h ?? "")}
          value={w.size?.h}
          onCommit={(v) => update({ size: cleanSize({ ...w.size, h: v ?? undefined }) })}
        />
      </Row>

      {w.type === "GameFrame" && <GameFrameInfo w={w} />}

      <Anchors layout={layout} w={w} update={update} />

      {spec && spec.props.length > 0 && (
        <>
          <h4>Properties</h4>
          {spec.props.map((p) => (
            <PropRow
              key={p.name}
              spec={p}
              value={w.props[p.name]}
              list={w.type === "GameFrame" && p.name === "frame" ? "game-frame-names" : undefined}
              onCommit={(v) => commit([{ op: "setProps", id: w.id, props: { [p.name]: v } }])}
            />
          ))}
          {(w.type === "Table" || w.type === "ScrollList") && (
            <datalist id="sample-rows">
              {["fill", "samples", "0", "1", "3"].map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          )}
          {w.type === "GameFrame" && (
            <datalist id="game-frame-names">
              {GAME_FRAME_NAMES.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          )}
        </>
      )}

      {spec && spec.scripts.length > 0 && <Scripts layout={layout} w={w} scripts={spec.scripts} commit={commit} />}
    </>
  );
}

/** What the game frame a GameFrame stands for is: read only, from the game-frame catalog. */
function GameFrameInfo({ w }: { w: Widget }) {
  const info = gameInfo(w);
  const spec = info.spec;
  return (
    <div className="game-info" data-testid="game-frame-info">
      <p>
        The game's <b>{info.name}</b>: not created by the layout; what you put in it is added to it{" "}
        {info.addon ? `once ${info.addon} has loaded it` : "(it's always there)"}.
      </p>
      {spec ? (
        <>
          <p>
            Size {spec.size.w} x {spec.size.h}. Tabs: {spec.tabs.length ? spec.tabs.join(", ") : "none"} ({info.tabSystem}).
          </p>
          <p>Regions to anchor to: {spec.regions.map((r) => r.name).join(", ")}.</p>
          {spec.uncertain && <p className="muted">Not sure on this client: {spec.uncertain}</p>}
        </>
      ) : (
        <p className="muted">Not in the game-frame catalog: give it its size; it has no regions.</p>
      )}
    </div>
  );
}

function cleanSize(s: { w?: number; h?: number }): { w?: number; h?: number } | null {
  const out: { w?: number; h?: number } = {};
  if (s.w !== undefined) out.w = s.w;
  if (s.h !== undefined) out.h = s.h;
  return Object.keys(out).length ? out : null;
}

function Anchors({ layout, w, update }: { layout: Layout; w: Widget; update: (set: Record<string, unknown>) => void }) {
  const own = new Set(subtree(layout, w.id));
  const targets = [
    { value: "$parent", label: `$parent${w.parent ? ` (${w.parent})` : ""}` },
    { value: "UIParent", label: "UIParent (the screen)" },
    ...Object.keys(layout.widgets)
      .filter((id) => !own.has(id))
      .sort()
      .map((id) => ({ value: id })),
  ];
  const points = POINTS.map((p) => ({ value: p }));
  const change = (i: number, patch: Partial<Anchor>) =>
    update({ anchors: w.anchors.map((a, j) => (j === i ? { ...a, ...patch } : a)) });
  return (
    <>
      <h4>
        Anchors
        <button
          className="small right"
          onClick={() =>
            update({ anchors: [...w.anchors, { point: "TOPLEFT", relativeTo: "$parent", relativePoint: "TOPLEFT", x: 0, y: 0 }] })
          }
        >
          Add
        </button>
      </h4>
      {w.anchors.length === 0 && <p className="muted">No anchors: centred on its parent.</p>}
      {w.anchors.map((a, i) => (
        <div className="anchor-box" key={i} data-testid={`anchor-${i}`}>
          <Row label="Point">
            <SelectField label={`Anchor ${i + 1} point`} value={a.point} options={points} onCommit={(v) => change(i, { point: v as Anchor["point"] })} />
          </Row>
          <Row label="Relative to">
            <SelectField
              label={`Anchor ${i + 1} relative to`}
              value={a.relativeTo ?? "$parent"}
              options={targets}
              onCommit={(v) => change(i, { relativeTo: v })}
            />
          </Row>
          {regionsOf(layout, w, a).length > 0 && (
            <Row label="Region" title="A part of the game frame to anchor to, instead of the whole frame">
              <SelectField
                label={`Anchor ${i + 1} region`}
                value={a.region ?? ""}
                options={[{ value: "", label: "(the whole frame)" }, ...regionsOf(layout, w, a).map((r) => ({ value: r }))]}
                onCommit={(v) => change(i, { region: v || undefined })}
              />
            </Row>
          )}
          <Row label="Relative point">
            <SelectField
              label={`Anchor ${i + 1} relative point`}
              value={a.relativePoint ?? a.point}
              options={points}
              onCommit={(v) => change(i, { relativePoint: v as Anchor["point"] })}
            />
          </Row>
          <Row label="Offset">
            <NumberField label={`Anchor ${i + 1} x`} value={a.x ?? 0} onCommit={(v) => change(i, { x: v ?? 0 })} />
            <NumberField label={`Anchor ${i + 1} y`} value={a.y ?? 0} onCommit={(v) => change(i, { y: v ?? 0 })} />
          </Row>
          <button className="small" aria-label={`Remove anchor ${i + 1}`} onClick={() => update({ anchors: w.anchors.filter((_, j) => j !== i) })}>
            Remove anchor
          </button>
        </div>
      ))}
    </>
  );
}

/** The regions an anchor may hang on: those of the game frame it's relative to (none for other targets). */
function regionsOf(layout: Layout, w: Widget, a: Anchor): string[] {
  if (a.relativeTo === "UIParent") return [];
  let tid = a.relativeTo && a.relativeTo !== "$parent" ? a.relativeTo : w.parent;
  if ((!a.relativeTo || a.relativeTo === "$parent") && tid && layout.widgets[tid]?.type === "GameTab") tid = layout.widgets[tid].parent;
  const t = tid ? layout.widgets[tid] : undefined;
  if (!t || t.type !== "GameFrame") return [];
  return gameInfo(t).spec?.regions.map((r) => r.name) ?? [];
}

export function PropRow({ spec, value, onCommit, list }: { spec: PropSpec; value: unknown; onCommit: (v: unknown) => void; list?: string }) {
  const set = value !== undefined;
  const v = set ? value : spec.default;
  let control: React.ReactNode;
  switch (spec.type) {
    case "boolean":
      control = <input type="checkbox" aria-label={spec.name} checked={!!v} onChange={(e) => onCommit(e.target.checked)} />;
      break;
    case "number":
      control = <NumberField label={spec.name} value={typeof v === "number" ? v : undefined} optional onCommit={(n) => onCommit(n)} />;
      break;
    case "color":
      control = <ColorField label={spec.name} value={v} onCommit={onCommit} />;
      break;
    case "enum":
    case "font": {
      const opts = spec.options?.length ? spec.options : spec.type === "font" ? FONTS : [];
      const cur = typeof v === "string" ? v : "";
      const list = opts.includes(cur) || !cur ? opts : [cur, ...opts];
      control = <SelectField label={spec.name} value={cur} options={list.map((o) => ({ value: o, label: o || "(default)" }))} onCommit={onCommit} />;
      break;
    }
    case "stringList":
      control = <StringListField label={spec.name} value={Array.isArray(v) ? v.map(String) : []} onCommit={onCommit} />;
      break;
    case "rows":
      control = (
        <TextField
          label={spec.name}
          value={v === undefined || v === null ? "" : String(v)}
          list="sample-rows"
          placeholder="fill"
          validate={(x) => x === "" || x === "fill" || x === "samples" || /^\d+$/.test(x)}
          onCommit={(x) => onCommit(x === "" ? null : /^\d+$/.test(x) ? Number(x) : x)}
        />
      );
      break;
    case "columns":
      control = <ColumnsField label={spec.name} value={Array.isArray(v) ? (v as ColumnValue[]) : []} kinds={COLUMN_KINDS} justify={JUSTIFY} onCommit={onCommit} />;
      break;
    default:
      control = <TextField label={spec.name} value={v === undefined || v === null ? "" : String(v)} list={list} onCommit={onCommit} />;
  }
  return (
    <div className="row prop" title={spec.description}>
      <span className="row-label">
        {spec.name}
        {set && (
          <button className="reset" title="Back to the default" aria-label={`Reset ${spec.name}`} onClick={() => onCommit(null)}>
            ↺
          </button>
        )}
      </span>
      <span className="row-control">{control}</span>
    </div>
  );
}

function Scripts({ layout, w, scripts, commit }: { layout: Layout; w: Widget; scripts: ScriptName[]; commit: Commit }) {
  const handlers = existingHandlers(layout);
  const listId = "handler-names";
  const bind = (script: ScriptName, handler: string | null) =>
    commit([{ op: "setScript", id: w.id, script, binding: handler ? { ...w.scripts[script], handler } : null }]);
  return (
    <>
      <h4>Scripts</h4>
      <datalist id={listId}>
        {handlers.map((h) => (
          <option key={h} value={h} />
        ))}
      </datalist>
      {scripts.map((s) => {
        const b = w.scripts[s];
        return (
          <div className="row script" key={s} data-testid={`script-${s}`}>
            <span className="row-label">{s}</span>
            <span className="row-control">
              <TextField
                label={`${s} handler`}
                value={b?.handler ?? ""}
                list={listId}
                placeholder="not bound"
                validate={(v) => v === "" || LUA_IDENT.test(v)}
                onCommit={(v) => bind(s, v || null)}
              />
              {b ? (
                <button className="small" aria-label={`Unbind ${s}`} onClick={() => bind(s, null)}>
                  ×
                </button>
              ) : (
                <button className="small" aria-label={`Bind ${s}`} title={suggestHandler(w.id, s)} onClick={() => bind(s, suggestHandler(w.id, s))}>
                  Bind
                </button>
              )}
            </span>
          </div>
        );
      })}
    </>
  );
}
