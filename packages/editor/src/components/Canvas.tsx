// The canvas: the layout as the core draws it, with the editor's overlay on
// top (selection, resize handles, anchors, snap guides). Dragging works on a
// preview of the layout; letting go commits the operations once.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  applyOps,
  CATALOG,
  computeRects,
  hitTest,
  newId,
  renderSVG,
  applyState,
  type Layout,
  type Op,
  type Point,
  type Rect,
  type WidgetType,
} from "@wow-ui-designer/core";
import { useStore } from "../context";
import { useEditor } from "../store";
import {
  anchorTargetRect,
  handlePos,
  HANDLES,
  nearestPoint,
  pointPos,
  resizeRect,
  screenOf,
  snapRect,
  snapTargets,
  type Guide,
  type Handle,
} from "../geometry";
import { addOps, gameFrameDropOps, hitAll, moveOps, reanchorOps, resizeOps, subtree } from "../editOps";

/** The drag-and-drop type for widget types coming from the palette. */
export const WIDGET_MIME = "application/x-wow-widget";
/** The drag-and-drop type for the game's own windows coming from the palette. */
export const GAME_FRAME_MIME = "application/x-wow-game-frame";

const GRID = 8;
const SNAP_PX = 6;
const HANDLE_PX = 7;

interface View {
  zoom: number;
  x: number;
  y: number;
}

type Drag =
  | { kind: "pan"; cx: number; cy: number; view: View }
  | {
      kind: "move" | "resize";
      id: string;
      handle?: Handle;
      cx: number;
      cy: number;
      started: boolean;
      layout: Layout;
      rects: Record<string, Rect>;
      start: Rect;
      ops: Op[];
    };

interface Preview {
  layout: Layout;
  guides: Guide[];
  alt?: { target: string; point: Point };
}

function safeRects(layout: Layout | null): Record<string, Rect> {
  if (!layout) return {};
  try {
    return computeRects(layout);
  } catch {
    return {};
  }
}

function safeSVG(layout: Layout | null): string {
  if (!layout) return "";
  try {
    return renderSVG(layout, { scale: 1 });
  } catch (e) {
    return `<svg xmlns="http://www.w3.org/2000/svg"><text x="10" y="20" fill="#f66">${String(
      e instanceof Error ? e.message : e,
    ).replace(/[<&]/g, "")}</text></svg>`;
  }
}

/** Whether a widget type can hold other widgets (the catalog decides). */
export function isContainer(t: WidgetType): boolean {
  return CATALOG[t]?.canHaveChildren ?? false;
}

/** The container widget a drop at (x, y) goes into: the topmost one there, else the root. */
export function dropContainer(layout: Layout, rects: Record<string, Rect>, x: number, y: number): string {
  return hitAll(layout, rects, x, y).find((id) => isContainer(layout.widgets[id].type)) ?? layout.root;
}

export function Canvas() {
  const store = useStore();
  const layout = useEditor(store, (s) => s.layout);
  const name = useEditor(store, (s) => s.name);
  const selection = useEditor(store, (s) => s.selection);
  const flash = useEditor(store, (s) => s.flash);

  const [view, setView] = useState<View>({ zoom: 1, x: 40, y: 40 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const [grid, setGrid] = useState(true);
  // the layout state drawn (Layout.states), "" for the widgets' own props
  const [stateName, setStateName] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [flashing, setFlashing] = useState<{ ids: string[]; key: number }>({ ids: [], key: 0 });
  const [spaceDown, setSpaceDown] = useState(false);
  const drag = useRef<Drag | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const shown = useMemo(() => {
    const l = preview?.layout ?? layout;
    return l && stateName ? applyState(l, stateName) : l;
  }, [preview, layout, stateName]);
  const states = layout?.states ?? [];
  const rects = useMemo(() => safeRects(shown), [shown]);
  const baseRects = useMemo(() => safeRects(layout), [layout]);
  const svg = useMemo(() => safeSVG(shown), [shown]);
  const screen = layout ? screenOf(layout) : { w: 0, h: 0 };

  const toWorld = useCallback((clientX: number, clientY: number) => {
    const r = box.current!.getBoundingClientRect();
    const v = viewRef.current;
    return { x: (clientX - r.left - v.x) / v.zoom, y: (clientY - r.top - v.y) / v.zoom };
  }, []);

  // Fit the window into view whenever another layout is opened.
  const fit = useCallback(() => {
    const el = box.current;
    const l = store.getState().layout;
    if (!el || !l) return;
    const rs = safeRects(l);
    const r = rs[l.root] ?? { x: 0, y: 0, ...screenOf(l) };
    const vw = el.clientWidth || 800;
    const vh = el.clientHeight || 600;
    const zoom = Math.max(0.1, Math.min(2, (vw - 80) / Math.max(r.w, 1), (vh - 80) / Math.max(r.h, 1)));
    setView({ zoom, x: (vw - r.w * zoom) / 2 - r.x * zoom, y: (vh - r.h * zoom) / 2 - r.y * zoom });
  }, [store]);
  useEffect(() => {
    if (name) fit();
  }, [name, fit]);

  // Live changes from elsewhere flash briefly.
  useEffect(() => {
    if (!flash.ids.length) return;
    setFlashing(flash);
    const t = setTimeout(() => setFlashing({ ids: [], key: flash.key }), 1200);
    return () => clearTimeout(t);
  }, [flash]);

  // Space held down turns dragging into panning.
  useEffect(() => {
    const typing = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      return !!t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));
    };
    const down = (e: KeyboardEvent) => {
      if (e.code === "Space" && !typing(e)) {
        e.preventDefault();
        setSpaceDown(true);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "Space") setSpaceDown(false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  // Ctrl + wheel zooms around the pointer; the plain wheel pans.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = viewRef.current;
      if (e.ctrlKey || e.metaKey) {
        const r = el.getBoundingClientRect();
        const px = e.clientX - r.left;
        const py = e.clientY - r.top;
        const zoom = Math.max(0.1, Math.min(8, v.zoom * Math.exp(-e.deltaY * 0.0015)));
        setView({ zoom, x: px - ((px - v.x) * zoom) / v.zoom, y: py - ((py - v.y) * zoom) / v.zoom });
      } else {
        setView({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY });
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const zoomBy = (f: number) => {
    const el = box.current;
    const v = viewRef.current;
    const px = (el?.clientWidth ?? 800) / 2;
    const py = (el?.clientHeight ?? 600) / 2;
    const zoom = Math.max(0.1, Math.min(8, v.zoom * f));
    setView({ zoom, x: px - ((px - v.x) * zoom) / v.zoom, y: py - ((py - v.y) * zoom) / v.zoom });
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (!layout) return;
    if (e.button === 1 || (e.button === 0 && spaceDown)) {
      e.preventDefault();
      drag.current = { kind: "pan", cx: e.clientX, cy: e.clientY, view: viewRef.current };
      box.current?.setPointerCapture?.(e.pointerId);
      return;
    }
    if (e.button !== 0) return;
    const handle = (e.target as Element).closest?.("[data-handle]")?.getAttribute("data-handle") as Handle | null;
    if (handle && selection && baseRects[selection]) {
      drag.current = {
        kind: "resize",
        id: selection,
        handle,
        cx: e.clientX,
        cy: e.clientY,
        started: false,
        layout,
        rects: baseRects,
        start: baseRects[selection],
        ops: [],
      };
    } else {
      const p = toWorld(e.clientX, e.clientY);
      let id: string | null = null;
      try {
        id = hitTest(layout, p.x, p.y);
      } catch {
        id = hitAll(layout, baseRects, p.x, p.y)[0] ?? null;
      }
      store.select(id);
      // a GameTab's place is the game frame's tab row: it's selected, not dragged
      if (!id || !baseRects[id] || layout.widgets[id]?.type === "GameTab") return;
      drag.current = {
        kind: "move",
        id,
        cx: e.clientX,
        cy: e.clientY,
        started: false,
        layout,
        rects: baseRects,
        start: baseRects[id],
        ops: [],
      };
    }
    box.current?.setPointerCapture?.(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dxc = e.clientX - d.cx;
    const dyc = e.clientY - d.cy;
    if (d.kind === "pan") {
      setView({ ...d.view, x: d.view.x + dxc, y: d.view.y + dyc });
      return;
    }
    if (!d.started && Math.abs(dxc) < 3 && Math.abs(dyc) < 3) return;
    d.started = true;
    const zoom = viewRef.current.zoom;
    const dx = dxc / zoom;
    const dy = dyc / zoom;
    const own = new Set(subtree(d.layout, d.id));
    const others = Object.entries(d.rects)
      .filter(([id]) => !own.has(id) && !d.layout.widgets[id]?.editorHidden)
      .map(([, r]) => r);
    others.push({ x: 0, y: 0, ...screenOf(d.layout) });
    const targets = snapTargets(others);
    const snapOpts = { threshold: SNAP_PX / zoom, grid: grid ? GRID : 0 };
    let ops: Op[] = [];
    let guides: Guide[] = [];
    let alt: Preview["alt"];
    if (d.kind === "move") {
      const moved = { ...d.start, x: d.start.x + dx, y: d.start.y + dy };
      if (e.altKey) {
        const p = toWorld(e.clientX, e.clientY);
        const target = hitAll(d.layout, d.rects, p.x, p.y).find((id) => !own.has(id));
        if (target) {
          const rp = nearestPoint(d.rects[target], p.x, p.y);
          const tp = pointPos(d.rects[target], rp);
          const point = nearestPoint(moved, tp.x, tp.y);
          ops = reanchorOps(d.layout, d.rects, d.id, roundRect(moved), target, rp, point);
          alt = { target, point: rp };
        }
      }
      if (!alt) {
        const s = snapRect(moved, targets, snapOpts);
        guides = s.guides;
        ops = moveOps(d.layout, d.rects, d.id, s.rect.x - d.start.x, s.rect.y - d.start.y);
      }
    } else {
      const r = resizeRect(d.start, d.handle!, dx, dy);
      const s = snapRect(r, targets, { ...snapOpts, handle: d.handle });
      guides = s.guides;
      ops = resizeOps(d.layout, d.rects, d.id, roundRect(s.rect));
    }
    d.ops = ops;
    try {
      setPreview({ layout: ops.length ? applyOps(d.layout, ops).layout : d.layout, guides, alt });
    } catch {
      setPreview(null);
    }
  };

  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    setPreview(null);
    if (d && d.kind !== "pan" && d.started && d.ops.length) store.commit(d.ops);
  };

  const onDragOver = (e: React.DragEvent) => {
    if (!layout) return;
    const types = Array.from(e.dataTransfer.types);
    if (types.includes(GAME_FRAME_MIME)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      setDropTarget(null);
      return;
    }
    if (!types.includes(WIDGET_MIME)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    const p = toWorld(e.clientX, e.clientY);
    setDropTarget(dropContainer(layout, baseRects, p.x, p.y));
  };

  const onDrop = (e: React.DragEvent) => {
    setDropTarget(null);
    if (!layout) return;
    const frame = e.dataTransfer.getData(GAME_FRAME_MIME);
    if (frame) {
      e.preventDefault();
      const p = toWorld(e.clientX, e.clientY);
      const { ops, id } = gameFrameDropOps(layout, frame, p.x, p.y);
      if (ops.length) {
        store.commit(ops, id);
        if (ops[0].op === "update") setTimeout(fit, 0);
      }
      return;
    }
    const type = e.dataTransfer.getData(WIDGET_MIME) as WidgetType;
    if (!type || !CATALOG[type]) return;
    e.preventDefault();
    const p = toWorld(e.clientX, e.clientY);
    const parent = dropContainer(layout, baseRects, p.x, p.y);
    const id = newId(layout, type);
    store.commit(addOps(layout, baseRects, type, parent, id, p.x, p.y, CATALOG[type].defaultSize), id);
  };

  // From world (screen units) to pixels in the canvas box.
  const vx = (x: number) => view.x + x * view.zoom;
  const vy = (y: number) => view.y + y * view.zoom;
  const vr = (r: Rect) => ({ x: vx(r.x), y: vy(r.y), w: r.w * view.zoom, h: r.h * view.zoom });

  const sel = selection && shown?.widgets[selection] ? selection : null;
  const selRect = sel ? rects[sel] : undefined;

  return (
    <div className="canvas-wrap">
      <div className="canvas-tools">
        <button onClick={() => zoomBy(1 / 1.25)} title="Zoom out">−</button>
        <span className="zoom" data-testid="zoom">{Math.round(view.zoom * 100)}%</span>
        <button onClick={() => zoomBy(1.25)} title="Zoom in">+</button>
        <button onClick={fit} title="Fit the window into view">Fit</button>
        <label title="Snap to an 8 unit grid">
          <input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} /> Grid
        </label>
        {states.length > 0 && (
          <label title="Draw the layout in one of its states (f:SetState in the game)">
            State{" "}
            <select aria-label="State" data-testid="state-picker" value={states.some((x) => x.name === stateName) ? stateName : ""} onChange={(e) => setStateName(e.target.value)}>
              <option value="">(as laid out)</option>
              {states.map((x) => (
                <option key={x.name} value={x.name}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <span className="hint">Alt-drag: anchor to a point · Space-drag: pan · Ctrl+wheel: zoom</span>
      </div>
      <div
        ref={box}
        className={`canvas${spaceDown ? " panning" : ""}`}
        data-testid="canvas"
        data-zoom={view.zoom}
        data-pan-x={view.x}
        data-pan-y={view.y}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDragOver={onDragOver}
        onDragLeave={() => setDropTarget(null)}
        onDrop={onDrop}
        onAuxClick={(e) => e.preventDefault()}
      >
        {layout ? (
          <>
            <div
              className="stage"
              style={{
                width: screen.w,
                height: screen.h,
                transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`,
              }}
              dangerouslySetInnerHTML={{ __html: svg }}
            />
            <svg className="overlay" width="100%" height="100%">
              {grid && GRID * view.zoom >= 5 && (
                <>
                  <defs>
                    <pattern
                      id="grid"
                      width={GRID * view.zoom}
                      height={GRID * view.zoom}
                      patternUnits="userSpaceOnUse"
                      x={view.x}
                      y={view.y}
                    >
                      <path d={`M ${GRID * view.zoom} 0 L 0 0 0 ${GRID * view.zoom}`} className="grid-line" />
                    </pattern>
                  </defs>
                  <rect x={vx(0)} y={vy(0)} width={screen.w * view.zoom} height={screen.h * view.zoom} fill="url(#grid)" />
                </>
              )}
              {dropTarget && rects[dropTarget] && <RectBox r={vr(rects[dropTarget])} className="drop-target" />}
              {flashing.ids
                .filter((id) => rects[id])
                .map((id) => (
                  <RectBox key={`${flashing.key}-${id}`} r={vr(rects[id])} className="flash" />
                ))}
              {preview?.guides.map((g, i) =>
                g.axis === "x" ? (
                  <line key={i} className="guide" x1={vx(g.at)} x2={vx(g.at)} y1={vy(g.from)} y2={vy(g.to)} />
                ) : (
                  <line key={i} className="guide" y1={vy(g.at)} y2={vy(g.at)} x1={vx(g.from)} x2={vx(g.to)} />
                ),
              )}
              {preview?.alt && rects[preview.alt.target] && (
                <>
                  <RectBox r={vr(rects[preview.alt.target])} className="alt-target" />
                  <circle
                    className="alt-point"
                    r={5}
                    cx={vx(pointPos(rects[preview.alt.target], preview.alt.point).x)}
                    cy={vy(pointPos(rects[preview.alt.target], preview.alt.point).y)}
                  />
                </>
              )}
              {sel && selRect && shown && (
                <g data-testid="selection">
                  {shown.widgets[sel].anchors.map((a, i) => {
                    const own = pointPos(selRect, a.point);
                    const t = pointPos(anchorTargetRect(shown, rects, sel, a), a.relativePoint ?? a.point);
                    return (
                      <g key={i} className="anchor">
                        <line x1={vx(own.x)} y1={vy(own.y)} x2={vx(t.x)} y2={vy(t.y)} />
                        <circle className="anchor-target" cx={vx(t.x)} cy={vy(t.y)} r={3} />
                        <circle className="anchor-own" cx={vx(own.x)} cy={vy(own.y)} r={4} />
                      </g>
                    );
                  })}
                  <RectBox r={vr(selRect)} className="selected" />
                  {HANDLES.map((h) => {
                    const p = handlePos(selRect, h);
                    return (
                      <rect
                        key={h}
                        data-handle={h}
                        className={`handle handle-${h}`}
                        x={vx(p.x) - HANDLE_PX / 2}
                        y={vy(p.y) - HANDLE_PX / 2}
                        width={HANDLE_PX}
                        height={HANDLE_PX}
                      />
                    );
                  })}
                </g>
              )}
            </svg>
          </>
        ) : (
          <div className="empty">No layout open. Make one with “New” above.</div>
        )}
      </div>
    </div>
  );
}

function RectBox({ r, className }: { r: Rect; className: string }) {
  return <rect className={className} x={r.x} y={r.y} width={Math.max(r.w, 0)} height={Math.max(r.h, 0)} />;
}

function roundRect(r: Rect): Rect {
  return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) };
}
