// Small input controls for the inspector. Text and number fields keep a
// draft while typing and commit on Enter or when they lose focus, so one
// edit makes one operation (and one undo step).
import { useEffect, useState } from "react";

export function TextField(props: {
  value: string;
  onCommit: (v: string) => void;
  label: string;
  placeholder?: string;
  validate?: (v: string) => boolean;
  list?: string;
}) {
  const [draft, setDraft] = useState(props.value);
  useEffect(() => setDraft(props.value), [props.value]);
  const ok = !props.validate || props.validate(draft);
  const commit = () => {
    if (draft === props.value) return;
    if (ok) props.onCommit(draft);
    else setDraft(props.value);
  };
  return (
    <input
      type="text"
      aria-label={props.label}
      className={ok ? "" : "invalid"}
      value={draft}
      placeholder={props.placeholder}
      list={props.list}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") setDraft(props.value);
      }}
    />
  );
}

/** A number; an empty field commits `null` (unset) when `optional`. */
export function NumberField(props: {
  value: number | undefined;
  onCommit: (v: number | null) => void;
  label: string;
  optional?: boolean;
  placeholder?: string;
}) {
  const text = props.value === undefined || props.value === null ? "" : String(props.value);
  const [draft, setDraft] = useState(text);
  useEffect(() => setDraft(text), [text]);
  const commit = () => {
    if (draft === text) return;
    if (draft.trim() === "") {
      if (props.optional) props.onCommit(null);
      else setDraft(text);
      return;
    }
    const n = Number(draft);
    if (Number.isFinite(n)) props.onCommit(n);
    else setDraft(text);
  };
  return (
    <input
      type="text"
      inputMode="decimal"
      className="num"
      aria-label={props.label}
      value={draft}
      placeholder={props.placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") setDraft(text);
        if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          // Step the value like a spin box (Shift steps by 10).
          e.preventDefault();
          const step = (e.shiftKey ? 10 : 1) * (e.key === "ArrowUp" ? 1 : -1);
          const n = (Number(draft) || 0) + step;
          setDraft(String(n));
          props.onCommit(n);
        }
      }}
    />
  );
}

export function SelectField(props: {
  value: string;
  options: { value: string; label?: string }[];
  onCommit: (v: string) => void;
  label: string;
}) {
  return (
    <select aria-label={props.label} value={props.value} onChange={(e) => props.onCommit(e.target.value)}>
      {props.options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label ?? o.value}
        </option>
      ))}
    </select>
  );
}

/** A list of strings (tabs, dropdown items): edit, add, remove, move. */
export function StringListField(props: { value: string[]; onCommit: (v: string[]) => void; label: string }) {
  const [draft, setDraft] = useState(props.value);
  useEffect(() => setDraft(props.value), [props.value]);
  const commit = (next: string[]) => {
    setDraft(next);
    if (JSON.stringify(next) !== JSON.stringify(props.value)) props.onCommit(next);
  };
  return (
    <div className="string-list" aria-label={props.label} role="group">
      {draft.map((s, i) => (
        <div key={i} className="string-row">
          <input
            type="text"
            aria-label={`${props.label} ${i + 1}`}
            value={s}
            onChange={(e) => setDraft(draft.map((x, j) => (j === i ? e.target.value : x)))}
            onBlur={() => commit(draft)}
            onKeyDown={(e) => e.key === "Enter" && commit(draft)}
          />
          <button
            title="Move up"
            disabled={i === 0}
            onClick={() => {
              const n = [...draft];
              [n[i - 1], n[i]] = [n[i], n[i - 1]];
              commit(n);
            }}
          >
            ↑
          </button>
          <button title="Remove" aria-label={`Remove ${props.label} ${i + 1}`} onClick={() => commit(draft.filter((_, j) => j !== i))}>
            ×
          </button>
        </div>
      ))}
      <button className="small" onClick={() => commit([...draft, `Item ${draft.length + 1}`])}>
        Add
      </button>
    </div>
  );
}

/**
 * Colours may be stored as "#rrggbb", "#rrggbbaa", [r, g, b, a?] or
 * { r, g, b, a? } (0..1). The field edits colour and alpha and writes the
 * value back in the shape it came in.
 */
export function parseColor(v: unknown): { hex: string; a: number; shape: "hex" | "array" | "object" } {
  const to2 = (n: number) => Math.round(Math.max(0, Math.min(1, n)) * 255).toString(16).padStart(2, "0");
  if (typeof v === "string" && /^#?[0-9a-f]{6}([0-9a-f]{2})?$/i.test(v)) {
    const s = v.replace("#", "");
    return { hex: `#${s.slice(0, 6).toLowerCase()}`, a: s.length === 8 ? parseInt(s.slice(6), 16) / 255 : 1, shape: "hex" };
  }
  if (Array.isArray(v) && v.length >= 3) {
    return { hex: `#${to2(+v[0])}${to2(+v[1])}${to2(+v[2])}`, a: v[3] === undefined ? 1 : +v[3], shape: "array" };
  }
  if (v && typeof v === "object" && "r" in v) {
    const o = v as { r: number; g: number; b: number; a?: number };
    return { hex: `#${to2(o.r)}${to2(o.g)}${to2(o.b)}`, a: o.a ?? 1, shape: "object" };
  }
  return { hex: "#ffffff", a: 1, shape: "hex" };
}

export function formatColor(hex: string, a: number, shape: "hex" | "array" | "object"): unknown {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const round = (n: number) => Math.round(n * 1000) / 1000;
  if (shape === "array") return [round(r), round(g), round(b), round(a)];
  if (shape === "object") return { r: round(r), g: round(g), b: round(b), a: round(a) };
  return a >= 1 ? hex : `${hex}${Math.round(a * 255).toString(16).padStart(2, "0")}`;
}

export function ColorField(props: { value: unknown; onCommit: (v: unknown) => void; label: string }) {
  const c = parseColor(props.value);
  return (
    <span className="color-field">
      <input type="color" aria-label={props.label} value={c.hex} onChange={(e) => props.onCommit(formatColor(e.target.value, c.a, c.shape))} />
      <NumberField
        label={`${props.label} alpha`}
        value={Math.round(c.a * 100) / 100}
        onCommit={(a) => props.onCommit(formatColor(c.hex, Math.max(0, Math.min(1, a ?? 1)), c.shape))}
      />
    </span>
  );
}
