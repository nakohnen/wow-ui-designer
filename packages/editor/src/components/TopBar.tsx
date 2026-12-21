// The top bar: the project's layouts (open, new, delete), the save state,
// undo and redo, Generate Lua and the issues list.
import { useMemo, useState } from "react";
import { generateLua, validate, type GeneratedLua, type Issue } from "@wow-ui-designer/core";
import { useStore } from "../context";
import { useEditor } from "../store";
import { LUA_IDENT } from "../editOps";

export function TopBar() {
  const store = useStore();
  const names = useEditor(store, (s) => s.names);
  const name = useEditor(store, (s) => s.name);
  const layout = useEditor(store, (s) => s.layout);
  const save = useEditor(store, (s) => s.save);
  const live = useEditor(store, (s) => s.live);
  const canUndo = useEditor(store, (s) => s.undo.length > 0);
  const canRedo = useEditor(store, (s) => s.redo.length > 0);
  const notice = useEditor(store, (s) => s.notice);
  const [dialog, setDialog] = useState<"new" | "generate" | "issues" | null>(null);

  const issues = useMemo<Issue[]>(() => {
    if (!layout) return [];
    try {
      return validate(layout);
    } catch (e) {
      return [{ level: "error", message: e instanceof Error ? e.message : String(e) }];
    }
  }, [layout]);
  const errors = issues.filter((i) => i.level === "error").length;

  return (
    <header className="topbar">
      <span className="brand">WoW UI Designer</span>
      <select aria-label="Layout" value={name ?? ""} onChange={(e) => void store.open(e.target.value)}>
        {!name && <option value="">(no layout)</option>}
        {names.map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
      <button onClick={() => setDialog("new")}>New</button>
      <button
        disabled={!name}
        onClick={() => {
          if (name && confirm(`Delete the layout ${name}? Its file is removed from the project.`)) void store.remove(name);
        }}
      >
        Delete
      </button>
      <span className="sep" />
      <button disabled={!canUndo} onClick={() => store.undo()} title="Undo (Ctrl+Z)">
        Undo
      </button>
      <button disabled={!canRedo} onClick={() => store.redo()} title="Redo (Ctrl+Shift+Z)">
        Redo
      </button>
      <span className={`save save-${save.state}`} data-testid="save-state" title={save.message}>
        {save.state === "saved" ? "Saved" : save.state === "saving" ? "Saving…" : save.message ?? "Error"}
      </span>
      {notice && (
        <span className="notice" onClick={() => store.dismissNotice()} title="Dismiss">
          {notice}
        </span>
      )}
      <span className="grow" />
      <span className={`live ${live ? "on" : "off"}`} title={live ? "Following live changes" : "Not connected for live changes"}>
        {live ? "Live" : "Offline"}
      </span>
      <button
        className={`issues ${errors ? "has-errors" : issues.length ? "has-warnings" : ""}`}
        disabled={!layout}
        onClick={() => setDialog(dialog === "issues" ? null : "issues")}
        data-testid="issues-button"
      >
        Issues: {issues.length}
      </button>
      <button className="primary" disabled={!layout} onClick={() => setDialog("generate")}>
        Generate Lua
      </button>
      {dialog === "issues" && (
        <div className="popover issues-list" data-testid="issues-list">
          {issues.length === 0 && <div className="muted">No issues.</div>}
          {issues.map((i, k) => (
            <div
              key={k}
              className={`issue ${i.level}`}
              onClick={() => {
                if (i.widget) store.select(i.widget);
                setDialog(null);
              }}
            >
              <b>{i.level}</b> {i.widget && <code>{i.widget}</code>} {i.message}
            </div>
          ))}
        </div>
      )}
      {dialog === "new" && <NewDialog names={names} onClose={() => setDialog(null)} />}
      {dialog === "generate" && <GenerateDialog onClose={() => setDialog(null)} />}
    </header>
  );
}

function NewDialog({ names, onClose }: { names: string[]; onClose: () => void }) {
  const store = useStore();
  const [v, setV] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const bad = !LUA_IDENT.test(v) || names.includes(v);
  const go = async () => {
    if (bad) return;
    try {
      await store.create(v);
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal small" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="New layout">
        <h3>New layout</h3>
        <p className="muted">A Lua identifier: it names the generated file and the table in the addon.</p>
        <input
          autoFocus
          aria-label="Layout name"
          value={v}
          placeholder="MainWindow"
          className={v && bad ? "invalid" : ""}
          onChange={(e) => setV(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void go();
            if (e.key === "Escape") onClose();
          }}
        />
        {v && names.includes(v) && <p className="error">There is a layout with that name already.</p>}
        {err && <p className="error">{err}</p>}
        <div className="buttons">
          <button onClick={onClose}>Cancel</button>
          <button className="primary" disabled={bad} onClick={() => void go()}>
            Create
          </button>
        </div>
      </div>
    </div>
  );
}

function GenerateDialog({ onClose }: { onClose: () => void }) {
  const store = useStore();
  const layout = useEditor(store, (s) => s.layout);
  const name = useEditor(store, (s) => s.name);
  const [tab, setTab] = useState<"layout" | "handlers">("layout");
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const gen = useMemo<GeneratedLua | { error: string } | null>(() => {
    if (!layout) return null;
    try {
      return generateLua(layout);
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }, [layout]);
  const write = async () => {
    if (!name) return;
    setBusy(true);
    try {
      const r = await store.api.generate(name);
      setResult({ ok: true, text: r.paths.length ? `Written: ${r.paths.join(", ")}` : "Written." });
    } catch (e) {
      setResult({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };
  const file = gen && !("error" in gen) ? (tab === "layout" ? gen.layoutFile : gen.handlersFile) : null;
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Generate Lua">
        <h3>Generate Lua</h3>
        {gen && "error" in gen ? (
          <p className="error">{gen.error}</p>
        ) : (
          gen && (
            <>
              <div className="tabs">
                <button className={tab === "layout" ? "active" : ""} onClick={() => setTab("layout")}>
                  {gen.layoutFile.path}
                </button>
                <button className={tab === "handlers" ? "active" : ""} onClick={() => setTab("handlers")}>
                  {gen.handlersFile.path}
                </button>
              </div>
              {tab === "handlers" && (
                <p className="muted">
                  The handlers file is written only when it's missing; when it exists, only stubs for new handlers are appended.
                </p>
              )}
              <pre className="code" data-testid="generated-code">
                {file?.text}
              </pre>
              {gen.tocLines.length > 0 && (
                <p className="muted">
                  TOC lines: <code>{gen.tocLines.join("  ")}</code>
                </p>
              )}
            </>
          )
        )}
        {result && <p className={result.ok ? "ok" : "error"}>{result.text}</p>}
        <div className="buttons">
          <button onClick={() => file && void navigator.clipboard?.writeText(file.text)} disabled={!file}>
            Copy
          </button>
          <span className="grow" />
          <button onClick={onClose}>Close</button>
          <button className="primary" disabled={busy || !gen || "error" in gen} onClick={() => void write()}>
            Write to addon
          </button>
        </div>
      </div>
    </div>
  );
}
