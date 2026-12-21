// The MCP server: tools an LLM uses to build layouts, look at them and
// generate their Lua. The same server runs over stdio (`wow-ui-designer mcp`)
// and over Streamable HTTP at /mcp (`wow-ui-designer serve`).

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import * as z from "zod/v4";
import { CATALOG, GAME_FRAMES, GAME_FRAME_NAMES, computeRects, newId, renderPNG, type Issue, type Layout, type Op } from "./core.js";
import { GUIDE, INSTRUCTIONS } from "./guide.js";
import { UserError } from "./names.js";
import { formatIssues, type LayoutState, type ProjectStore } from "./store.js";
import { VERSION } from "./version.js";

const POINTS = ["TOPLEFT", "TOP", "TOPRIGHT", "LEFT", "CENTER", "RIGHT", "BOTTOMLEFT", "BOTTOM", "BOTTOMRIGHT"] as const;
const TYPES = ["Window", "Frame", "Button", "CheckButton", "EditBox", "Text", "Texture", "ScrollList", "Slider", "StatusBar", "Tabs", "Dropdown", "GameFrame", "ResizeGrip", "GameTab", "Table", "Money", "Custom", "ItemSlot", "ItemGrid"] as const;
const SCRIPTS = [
  "OnClick", "OnEnter", "OnLeave", "OnShow", "OnHide", "OnMouseDown", "OnMouseUp", "OnMouseWheel", "OnDragStart", "OnDragStop",
  "OnTextChanged", "OnEnterPressed", "OnEscapePressed", "OnEditFocusGained", "OnEditFocusLost", "OnValueChanged", "OnUpdate",
  "OnSizeChanged", "OnReceiveDrag", "OnTabSelected", "OnRowClick", "OnRowUpdate", "OnRowEnter", "OnSortChanged",
  "OnSlotUpdate", "OnSlotClick", "OnSlotEnter", "OnSlotDragStart", "OnSlotDragStop", "OnSelect", "OnResized", "OnAttached",
] as const;

// ---- input schemas ---------------------------------------------------------

const layoutName = z.string().describe("The layout's name, a Lua identifier such as \"MainWindow\" (see list_layouts).");
const widgetId = z.string().describe("A widget id in the layout, a Lua identifier such as \"saveButton\".");

const anchor = z
  .object({
    point: z.enum(POINTS).describe("The point of this widget that gets pinned."),
    relativeTo: z.string().optional().describe("Id of the widget to pin to; default: the parent."),
    relativePoint: z.enum(POINTS).optional().describe("The point on that widget; default: the same as point."),
    region: z
      .string()
      .optional()
      .describe("Only with relativeTo a GameFrame: one of its regions (game_frames lists them, e.g. \"lastTab\", \"content\", \"closeButton\"); the anchor hangs on that part of the game's window."),
    x: z.number().optional().describe("Offset in pixels, positive to the RIGHT."),
    y: z.number().optional().describe("Offset in pixels, positive UP (negative goes down)."),
  })
  .describe("Pins a point of this widget to a point of another widget, like WoW's SetPoint.");

const anchors = z
  .array(anchor)
  .describe(
    "Where the widget sits. One anchor plus a size; two opposite anchors (TOPLEFT and BOTTOMRIGHT) stretch it; an empty list centres it in its parent. " +
      "Example, 12 px in from the parent's top-left: [{\"point\":\"TOPLEFT\",\"x\":12,\"y\":-12}].",
  );

const size = z
  .object({ w: z.number().positive().optional(), h: z.number().positive().optional() })
  .describe("Width and height in pixels; a side left out comes from the anchors or the type's default.");

const props = z
  .record(z.string(), z.unknown())
  .describe("Type-specific properties (see catalog), e.g. {\"text\":\"Save\"} for a Button. With update, a null value removes a property.");

const binding = z.object({
  handler: z.string().describe("The handler function's name, a Lua identifier such as \"OnSaveClick\"."),
  note: z.string().optional().describe("A comment put above the generated stub."),
});

const widgetInput = z.object({
  id: z.string(),
  type: z.enum(TYPES),
  parent: z.string().optional(),
  children: z.array(z.string()).optional(),
  globalName: z.string().optional(),
  anchors: z.array(anchor).default([]),
  size: size.optional(),
  props: z.record(z.string(), z.unknown()).default({}),
  scripts: z.record(z.string(), binding).default({}),
  editorHidden: z.boolean().optional(),
});

const opSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("add"), widget: widgetInput, index: z.number().int().optional() }),
  z.object({
    op: z.literal("update"),
    id: z.string(),
    set: z
      .object({
        type: z.enum(TYPES).optional(),
        globalName: z.string().optional(),
        anchors: z.array(anchor).optional(),
        size: size.optional(),
        props: z.record(z.string(), z.unknown()).optional(),
        scripts: z.record(z.string(), binding).optional(),
        editorHidden: z.boolean().optional(),
      })
      .describe("Fields replaced as a whole."),
  }),
  z.object({ op: z.literal("setProps"), id: z.string(), props: z.record(z.string(), z.unknown()).describe("Merged; null removes a prop.") }),
  z.object({ op: z.literal("setScript"), id: z.string(), script: z.enum(SCRIPTS), binding: binding.nullable() }),
  z.object({ op: z.literal("remove"), id: z.string().describe("Removed with all its descendants.") }),
  z.object({ op: z.literal("reparent"), id: z.string(), parent: z.string(), index: z.number().int().optional() }),
  z.object({ op: z.literal("reorder"), id: z.string(), index: z.number().int() }),
  z.object({ op: z.literal("rename"), id: z.string(), to: z.string().describe("New id; every reference is fixed.") }),
  z.object({
    op: z.literal("setLayout"),
    set: z.object({
      name: z.string().optional(),
      addon: z.string().optional(),
      handlers: z.string().optional(),
      screen: z.object({ w: z.number(), h: z.number() }).optional(),
      states: z
        .array(
          z.object({
            name: z.string(),
            show: z.array(z.string()).optional().describe("Widgets shown in this state; a widget some state shows is hidden in the others."),
            hide: z.array(z.string()).optional().describe("Widgets hidden in this state (shown again in the others)."),
            props: z.record(z.string(), z.record(z.string(), z.unknown())).optional().describe("Prop overrides by widget id: text, title, disabled, checked, selected, money, hidden."),
            note: z.string().optional(),
          }),
        )
        .nullable()
        .optional()
        .describe("The layout's states (f:SetState(name) in the Lua; render takes state). null removes them."),
      startState: z.string().nullable().optional().describe("The state Create starts in."),
    }),
  }),
]);

// ---- result helpers --------------------------------------------------------

function text(t: string): CallToolResult {
  return { content: [{ type: "text", text: t }] };
}

function fail(e: unknown): CallToolResult {
  let msg = e instanceof Error ? e.message : String(e);
  if (e instanceof UserError && e.issues?.length && !msg.includes("\n- ")) msg += "\n" + formatIssues(e.issues as Issue[]);
  return { content: [{ type: "text", text: `Error: ${msg}` }], isError: true };
}

/** Runs a tool body; any error becomes a text result the model can act on. */
async function guard(fn: () => CallToolResult | Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await fn();
  } catch (e) {
    return fail(e);
  }
}

function issuesText(issues: Issue[]): string {
  return issues.length ? `Issues (${issues.length}):\n${formatIssues(issues)}` : "No issues.";
}

/** The widget tree with each widget's rectangle on the screen (x, y from the top left, y down). */
export function treeText(layout: Layout): string {
  let rects: Record<string, { x: number; y: number; w: number; h: number }> = {};
  try {
    rects = computeRects(layout);
  } catch {
    /* an invalid layout still gets its tree */
  }
  const lines: string[] = [];
  const walk = (id: string, depth: number) => {
    const w = layout.widgets[id];
    if (!w) return;
    const r = rects[id];
    const label = typeof w.props?.text === "string" ? ` "${w.props.text}"` : typeof w.props?.title === "string" ? ` "${w.props.title}"` : "";
    const where = r ? ` ${Math.round(r.w)}x${Math.round(r.h)} at (${Math.round(r.x)},${Math.round(r.y)})` : "";
    const scripts = Object.entries(w.scripts ?? {})
      .map(([s, b]) => `${s}→${b?.handler}`)
      .join(", ");
    lines.push(`${"  ".repeat(depth)}- ${id} ${w.type}${label}${where}${scripts ? ` [${scripts}]` : ""}`);
    for (const c of w.children ?? []) walk(c, depth + 1);
  };
  walk(layout.root, 0);
  return lines.join("\n");
}

function changed(what: string, s: LayoutState): CallToolResult {
  return text(`${what}\n\nWidgets (screen pixels, y down):\n${treeText(s.layout)}\n\n${issuesText(s.issues)}\nCall render to see it.`);
}

// ---- the server ------------------------------------------------------------

export function createMcpServer(store: ProjectStore): McpServer {
  const server = new McpServer({ name: "wow-ui-designer", version: VERSION }, { instructions: INSTRUCTIONS });
  const by = "mcp" as const;

  server.registerTool(
    "list_layouts",
    {
      title: "List layouts",
      description: "Lists the layouts (addon windows) in the project, with their widget counts. Use a name from here with the other tools.",
      inputSchema: {},
    },
    () =>
      guard(() => {
        const list = store.list();
        if (!list.length) return text("The project has no layouts yet. Create one with create_layout.");
        return text(
          list.map((l) => (l.error ? `- ${l.name}: cannot be loaded: ${l.error}` : `- ${l.name}${l.addon ? ` (addon ${l.addon})` : ""}: ${l.widgets} widgets`)).join("\n"),
        );
      }),
  );

  server.registerTool(
    "get_layout",
    {
      title: "Get a layout",
      description:
        "Returns a layout as JSON (every widget with its type, parent, children, anchors, size, props and scripts), followed by its widget tree with screen rectangles and its issues.",
      inputSchema: { name: layoutName },
    },
    ({ name }) =>
      guard(() => {
        const s = store.get(name);
        return text(`${JSON.stringify(s.layout, null, 2)}\n\nWidgets (screen pixels, y down):\n${treeText(s.layout)}\n\n${issuesText(s.issues)}`);
      }),
  );

  server.registerTool(
    "create_layout",
    {
      title: "Create a layout",
      description:
        "Creates a new layout: one addon window, a root Window widget (title bar, close button) centred on the screen. Then add widgets to it with add_widget, using the root's id (shown in the result) as their parent. " +
        "With gameFrame, the layout changes one of the game's own windows instead: its root is a GameFrame standing in for it (where and as big as the game has it), and what you add to it (a ResizeGrip, a GameTab with a page, buttons on its regions) is added to the game's window once it exists.",
      inputSchema: {
        name: layoutName,
        addon: z.string().optional().describe("The addon's folder name, used in comments and paths."),
        w: z.number().positive().optional().describe("Width of the window in pixels (default 400; with gameFrame: the game window's)."),
        h: z.number().positive().optional().describe("Height of the window in pixels (default 300; with gameFrame: the game window's)."),
        gameFrame: z
          .string()
          .optional()
          .describe(`A game window to change, by its global name: ${GAME_FRAME_NAMES.join(", ")} (see game_frames), or another global frame name (then give w and h).`),
      },
    },
    ({ name, addon, w, h, gameFrame }) => guard(() => changed(`Created layout "${name}"${gameFrame ? ` on the game's ${gameFrame}` : ""}.`, store.create(name, { addon, w, h, gameFrame }, by))),
  );

  server.registerTool(
    "delete_layout",
    {
      title: "Delete a layout",
      description: "Deletes a layout's file from the project. Generated Lua files are left alone. This can't be undone.",
      inputSchema: { name: layoutName },
      annotations: { destructiveHint: true },
    },
    ({ name }) =>
      guard(() => {
        store.delete(name, by);
        return text(`Deleted layout "${name}".`);
      }),
  );

  server.registerTool(
    "catalog",
    {
      title: "Widget catalog",
      description:
        "Describes the widget types: what each is, its default size, whether it can hold children, its properties (name, type, default, options) and the scripts it can react to; then the game's own windows a GameFrame can stand in for (game_frames has their regions). Give a type to see only that one.",
      inputSchema: { type: z.enum(TYPES).optional().describe("Only this widget type.") },
      annotations: { readOnlyHint: true },
    },
    ({ type }) =>
      guard(() => {
        const specs = type ? [CATALOG[type]] : Object.values(CATALOG);
        let out = JSON.stringify(specs, null, 1);
        if (!type || type === "GameFrame" || type === "GameTab") {
          out +=
            "\n\nGame frames (GameFrame's frame prop; game_frames gives their regions and sizes):\n" +
            Object.values(GAME_FRAMES)
              .map((g) => `- ${g.name}: ${g.description}${g.addon ? ` Loaded later by ${g.addon}.` : ""} Tabs: ${g.tabs.length ? g.tabs.join(", ") : "none"} (${g.tabSystem}).`)
              .join("\n");
        }
        return text(out);
      }),
  );

  server.registerTool(
    "game_frames",
    {
      title: "The game's own windows",
      description:
        "The game windows a layout can change (a GameFrame stands in for one): each one's global name, the Blizzard addon that makes it (when it's loaded later), its usual size, its own tabs and how it switches them (a GameTab joins displayMode and panelTemplates rows), " +
        "and its regions: named parts to anchor to with an anchor's region (relativeTo the GameFrame). Give a name to see only that one.",
      inputSchema: { name: z.string().optional().describe("Only this game frame, e.g. \"AuctionHouseFrame\".") },
      annotations: { readOnlyHint: true },
    },
    ({ name }) =>
      guard(() => {
        if (name && !GAME_FRAMES[name]) throw new Error(`The catalog doesn't know "${name}". It knows: ${GAME_FRAME_NAMES.join(", ")}. Another global frame works too: give the GameFrame its size.`);
        const list = name ? [GAME_FRAMES[name]] : Object.values(GAME_FRAMES);
        return text(JSON.stringify(list, null, 1));
      }),
  );

  server.registerTool(
    "apply_ops",
    {
      title: "Apply operations",
      description:
        "Applies a list of low-level operations to a layout, all or none (the editor uses the same ones). Ops: add {widget}, update {id, set}, setProps {id, props}, " +
        "setScript {id, script, binding|null}, remove {id}, reparent {id, parent, index?}, reorder {id, index}, rename {id, to}, setLayout {set}. " +
        "Prefer add_widget / update_widget for single changes. Anchor offsets: x to the right, y UP. Returns the widget tree and the issues after the change.",
      inputSchema: { name: layoutName, ops: z.array(opSchema).min(1).describe("The operations, applied in order.") },
    },
    ({ name, ops }) => guard(() => changed(`Applied ${ops.length} operation(s) to "${name}".`, store.applyOps(name, ops as Op[], by))),
  );

  server.registerTool(
    "add_widget",
    {
      title: "Add a widget",
      description:
        "Adds a widget to a layout under a parent (the root Window's id, or any container). Place it with anchors: each pins a point of the widget " +
        "(TOPLEFT, TOP, CENTER, ...) to a point of its parent or another widget, offset by x (right) and y (UP, so use negative y to go down). " +
        "Example, a button 16 px from the window's bottom-right corner: anchors [{\"point\":\"BOTTOMRIGHT\",\"x\":-16,\"y\":16}], size {\"w\":100,\"h\":22}, props {\"text\":\"Save\"}. " +
        "See catalog for the types and their props. Returns the new id, the widget tree and any issues; call render to look at it.",
      inputSchema: {
        name: layoutName,
        type: z.enum(TYPES).describe("The widget type."),
        parent: widgetId.describe("Id of the parent widget (e.g. the root Window's id)."),
        id: z.string().optional().describe("The new widget's id, a Lua identifier; made up (\"button1\") when left out. Prefer meaningful ids like \"saveButton\"."),
        anchors: anchors.optional(),
        size: size.optional(),
        props: props.optional(),
        index: z.number().int().optional().describe("Position among the parent's children (later ones draw on top); default: last."),
      },
    },
    ({ name, type, parent, id, anchors: a, size: sz, props: p, index }) =>
      guard(() => {
        const layout = store.get(name).layout;
        const newWidgetId = id ?? newId(layout, type);
        const op: Op = {
          op: "add",
          widget: { id: newWidgetId, type, parent, anchors: a ?? [], props: p ?? {}, scripts: {}, ...(sz ? { size: sz } : {}) },
          ...(index !== undefined ? { index } : {}),
        };
        return changed(`Added ${type} "${newWidgetId}" to "${parent}".`, store.applyOps(name, [op], by));
      }),
  );

  server.registerTool(
    "update_widget",
    {
      title: "Update a widget",
      description:
        "Changes a widget: anchors and size replace the old ones as a whole; props are merged (a null value removes a prop). " +
        "Anchor offsets: x to the right, y UP. To move a widget, give its anchors again with new offsets. Returns the widget tree and the issues.",
      inputSchema: {
        name: layoutName,
        id: widgetId,
        anchors: anchors.optional(),
        size: size.optional(),
        props: props.optional(),
        globalName: z.string().optional().describe("A global frame name (a Lua identifier), only if the addon needs one."),
        editorHidden: z.boolean().optional().describe("Hide the widget in the editor's canvas (it's still generated)."),
        parent: z.string().optional().describe("Move the widget under another parent."),
      },
    },
    ({ name, id, anchors: a, size: sz, props: p, globalName, editorHidden, parent }) =>
      guard(() => {
        const ops: Op[] = [];
        const set: Extract<Op, { op: "update" }>["set"] = {};
        if (a) set.anchors = a;
        if (sz) set.size = sz;
        if (globalName !== undefined) set.globalName = globalName;
        if (editorHidden !== undefined) set.editorHidden = editorHidden;
        if (parent !== undefined) ops.push({ op: "reparent", id, parent });
        if (Object.keys(set).length) ops.push({ op: "update", id, set });
        if (p) ops.push({ op: "setProps", id, props: p });
        if (!ops.length) throw new UserError("Nothing to change: give anchors, size, props, globalName, editorHidden or parent.");
        return changed(`Updated "${id}".`, store.applyOps(name, ops, by));
      }),
  );

  server.registerTool(
    "remove_widget",
    {
      title: "Remove a widget",
      description: "Removes a widget and everything inside it. Widgets anchored to it then have broken anchors (listed in the issues): fix them with update_widget.",
      inputSchema: { name: layoutName, id: widgetId },
    },
    ({ name, id }) => guard(() => changed(`Removed "${id}".`, store.applyOps(name, [{ op: "remove", id }], by))),
  );

  server.registerTool(
    "set_script",
    {
      title: "Bind a script",
      description:
        "Makes a widget react to a script (OnClick, OnEnter, OnTextChanged, ...; catalog lists which a type allows) by calling a handler function the addon author writes, " +
        "e.g. OnClick → \"OnSaveClick\". The generated handlers file gets a stub for it. Give handler null to unbind.",
      inputSchema: {
        name: layoutName,
        id: widgetId,
        script: z.enum(SCRIPTS).describe("The script name."),
        handler: z.string().nullable().describe("The handler function's name (a Lua identifier), or null to remove the binding."),
        note: z.string().optional().describe("A comment for the generated stub, e.g. what the handler should do."),
      },
    },
    ({ name, id, script, handler, note }) =>
      guard(() =>
        changed(
          handler ? `Bound ${id}.${script} to ${handler}.` : `Removed ${id}.${script}.`,
          store.applyOps(name, [{ op: "setScript", id, script, binding: handler ? { handler, ...(note ? { note } : {}) } : null }], by),
        ),
      ),
  );

  server.registerTool(
    "validate",
    {
      title: "Validate a layout",
      description: "Lists a layout's errors (anchor cycles, anchors to unknown widgets, bad ids...) and warnings. generate_lua refuses layouts with errors.",
      inputSchema: { name: layoutName },
      annotations: { readOnlyHint: true },
    },
    ({ name }) => guard(() => text(issuesText(store.get(name).issues))),
  );

  server.registerTool(
    "render",
    {
      title: "Render a layout",
      description:
        "Draws the layout as a PNG picture, looking like the game's default UI, so you can check your work: call it after changes. " +
        "Also returns the widget tree with each widget's rectangle and the issues.",
      inputSchema: {
        name: layoutName,
        scale: z.number().min(0.25).max(4).optional().describe("Pixels per WoW unit (default 1)."),
        showIds: z.boolean().optional().describe("Write each widget's id over it (useful to tell boxes apart)."),
        only: z.string().optional().describe("Draw only this widget and what's inside it, cropped to it (default: the root window)."),
        fullScreen: z.boolean().optional().describe("Draw the whole simulated screen instead of cropping to the window."),
        highlight: z.array(z.string()).optional().describe("Outline these widgets."),
        background: z.enum(["dark", "checker", "none"]).optional().describe("The screen behind the window (default dark)."),
        guides: z.boolean().optional().describe("Design aids (default true): dashed outlines of frames without a backdrop, hidden widgets drawn faint. false: as in the game, hidden widgets aren't drawn."),
        state: z.string().optional().describe("Draw the layout in this state (its states list)."),
      },
      annotations: { readOnlyHint: true },
    },
    ({ name, scale, showIds, only, fullScreen, highlight, background, guides, state }) =>
      guard(async () => {
        const s = store.get(name);
        if (only && !s.layout.widgets[only]) throw new UserError(`"only": there is no widget "${only}" in "${name}".`);
        if (state && !(s.layout.states ?? []).some((x) => x.name === state))
          throw new UserError(`"state": "${name}" has no state "${state}"; it has ${(s.layout.states ?? []).map((x) => x.name).join(", ") || "none"}.`);
        // Cropped to the window unless asked otherwise: the screen around it is empty.
        const crop = only ?? (fullScreen ? undefined : s.layout.root);
        const png = await renderPNG(s.layout, { scale, showIds, only: crop, highlight, background, guides, state });
        return {
          content: [
            { type: "image", data: Buffer.from(png).toString("base64"), mimeType: "image/png" },
            { type: "text", text: `Layout "${name}".\nWidgets (screen pixels, y down):\n${treeText(s.layout)}\n\n${issuesText(s.issues)}` },
          ],
        };
      }),
  );

  server.registerTool(
    "generate_lua",
    {
      title: "Generate Lua",
      description:
        "Generates the addon's Lua for a layout: <name>.lua builds the window (always regenerated, never edited by hand) and <name>Handlers.lua holds the handler functions " +
        "(created once; afterwards only stubs for new handlers are appended, existing code is never changed). Returns both texts and the TOC lines to add. " +
        "With write: true the files go into the project's output folder (designer.json \"output\").",
      inputSchema: {
        name: layoutName,
        write: z.boolean().optional().describe("Write the files (default false: only show them)."),
      },
    },
    ({ name, write }) =>
      guard(() => {
        const r = store.generate(name, { write: !!write });
        const parts = r.files.map(
          (f) => `--- ${f.relPath} (${f.status}${f.note ? `: ${f.note}` : ""})\n${f.text}`,
        );
        return text(
          `${write ? "Generated" : "Would generate (not written; pass write: true)"} for "${name}":\n\n${parts.join("\n\n")}\n\nTOC lines:\n${r.tocLines.join("\n")}\n\n${issuesText(r.issues)}`,
        );
      }),
  );

  server.registerTool(
    "undo",
    {
      title: "Undo",
      description: "Undoes the last change to a layout made through this server (the history lives in memory while the server runs).",
      inputSchema: { name: layoutName },
    },
    ({ name }) => guard(() => changed(`Undid the last change to "${name}".`, store.undo(name, by))),
  );

  server.registerTool(
    "redo",
    {
      title: "Redo",
      description: "Redoes the last change undone with undo.",
      inputSchema: { name: layoutName },
    },
    ({ name }) => guard(() => changed(`Redid the last undone change to "${name}".`, store.redo(name, by))),
  );

  server.registerResource(
    "guide",
    "designer://guide",
    { title: "How to design a window", description: "Anchors, the working loop and style tips for WoW UI Designer.", mimeType: "text/markdown" },
    (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: GUIDE }] }),
  );

  server.registerPrompt(
    "design-window",
    {
      title: "Design a window",
      description: "Starts designing an addon window with the guide at hand.",
      argsSchema: { what: z.string().optional().describe("What the window is for and what it should hold.") },
    },
    ({ what }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `${GUIDE}\n\n---\n\nDesign this window with the WoW UI Designer tools${what ? `: ${what}` : "."} Render it after each few changes and fix what looks wrong.`,
          },
        },
      ],
    }),
  );

  registerOracleTools(server, store); // asking the game (oracle.ts)
  return server;
}

// Imports are hoisted: this one sits here to keep the Oracle's hook in one place.
import { registerOracleTools } from "./oracle.js";
