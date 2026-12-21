# @wow-ui-designer/server

The local server of WoW UI Designer: it keeps the project folder on disk,
serves the editor and its JSON API, tells open editors about every change,
and offers the MCP server an LLM uses to build layouts, look at pictures of
them and generate their Lua.

## Build

From the repository root:

```sh
npm install
npm run build        # builds the core, the server and the editor
```

The command is `wow-ui-designer` (the package's bin), or
`node <path>/packages/server/dist/cli.js`.

## The project folder

```
<folder>/
  designer.json            optional: { "output": "../MyAddon/UI" }
  MainWindow.layout.json   one file per layout (a window)
  Settings.layout.json
```

- Layout names are Lua identifiers (`MainWindow`, `bank_frame`): they name
  the files and the Lua tables, so nothing can point outside the folder.
- Files are written atomically (a temporary file, then a rename) and checked
  when loaded; a broken file shows up in the list with its error.
- Generated Lua goes into `output` (relative to the project folder; default:
  the project folder itself). `<name>.lua` is always regenerated;
  `<name>Handlers.lua` is created once, and later only stubs for new
  handlers are appended: code you wrote in it is never changed.
- Undo and redo are kept per layout in the server's memory.

## `serve`: the editor

```sh
wow-ui-designer serve --project <folder> [--port 4410] [--editor <dir>]
```

Open <http://127.0.0.1:4410>. The server listens on 127.0.0.1 only and
answers only requests whose `Host` (and `Origin`, when sent) is localhost,
so web pages can't reach it.

It also watches the project folder: when another process changes a layout
file (an `mcp` started by an LLM client, a text editor), open editors get
the change. Its own writes are recognised and not sent twice.

### JSON API

| Request | Answer |
| --- | --- |
| `GET /api/layouts` | `{ layouts: [{ name, addon?, widgets?, error? }] }` |
| `POST /api/layouts` `{ name, addon?, w?, h? }` | 201, the new layout's state |
| `GET /api/layouts/:name` | `{ layout, issues, canUndo, canRedo }` |
| `PUT /api/layouts/:name` (`{ layout, client? }`, or a layout) | the state |
| `DELETE /api/layouts/:name` | `{ deleted: name }` |
| `POST /api/layouts/:name/ops` `{ ops: Op[], client? }` | the state (all ops or none; `null` in `setProps` removes a prop) |
| `POST /api/layouts/:name/undo`, `/redo` | the state |
| `GET /api/layouts/:name/render.png?scale=&ids=1&only=&highlight=a,b&background=&guides=0` | a PNG (`guides=0`: no dashed outlines on frames without a backdrop) |
| `POST /api/layouts/:name/generate` `{ write?: boolean }` (default true) | `{ files: [{ kind, path, relPath, text, status, note? }], tocLines, issues, outputDir }` |
| `GET /api/project`, `PUT /api/project` `{ output }` | the `designer.json` settings |

Errors are `{ error: string, issues?: Issue[] }` with a 4xx status: 400 bad
request or invalid ops, 404 no such layout, 409 already exists / nothing to
undo, 422 invalid layout or a layout with errors at generate.

### WebSocket `/ws`

On connecting: `{ type: "hello", layouts }`. Then for every change:

```json
{ "type": "layout", "name": "MainWindow", "layout": { ... }, "by": "editor" }
```

`by` is `"editor"` (the HTTP API), `"mcp"` (MCP tools in this server) or
`"file"` (another process changed the file, e.g. the stdio MCP server).
`client` is there when the change came with one: the editor sends a random
id per tab as `client` in the bodies of `POST /api/layouts`, `PUT`, `ops`,
`undo` and `redo` (or `?client=` on `DELETE`), and gets it back in the
broadcast, so a tab can tell its own changes apart even when the server
reshapes the layout. MCP and file changes carry no `client`.
`layout` is `null` when the layout was deleted; a rename is a delete of the
old name and a change of the new one.

### Developing the editor with Vite

Run the server, then Vite's dev server with a proxy to it, e.g. in
`packages/editor/vite.config.ts`:

```ts
server: {
  proxy: {
    "/api": "http://127.0.0.1:4410",
    "/mcp": "http://127.0.0.1:4410",
    "/ws": { target: "ws://127.0.0.1:4410", ws: true },
  },
},
```

```sh
node packages/server/dist/cli.js serve --project <folder>   # terminal 1
npm run dev -w @wow-ui-designer/editor                      # terminal 2
```

## MCP

The tools: `list_layouts`, `get_layout`, `create_layout` (with `gameFrame` to
change one of the game's windows), `delete_layout`, `catalog`, `game_frames`
(the game's windows, their tabs and regions), `apply_ops`, `add_widget`, `update_widget`, `remove_widget`,
`set_script`, `validate`, `render` (a PNG picture, cropped to the window unless `fullScreen`; `guides: false` leaves out the dashed outlines; plus the widget tree),
`generate_lua`, `undo`, `redo`. A resource `designer://guide` and a prompt
`design-window` explain how anchors work and how to go about a window.

### Over stdio (the client starts the server)

Claude Code:

```sh
claude mcp add wow-ui-designer -- node <path>/packages/server/dist/cli.js mcp --project <folder>
```

Other clients (Claude Desktop, Cursor, ...) take a JSON entry like:

```json
{
  "mcpServers": {
    "wow-ui-designer": {
      "command": "node",
      "args": ["<path>/packages/server/dist/cli.js", "mcp", "--project", "<folder>"]
    }
  }
}
```

With a `serve` running on the same folder, the editor follows what the LLM
does: the stdio server writes the files and `serve` picks the changes up.

### Over HTTP (while `serve` runs)

`serve` also offers MCP over Streamable HTTP at `http://127.0.0.1:4410/mcp`
(stateless, JSON responses):

```sh
claude mcp add --transport http wow-ui-designer http://127.0.0.1:4410/mcp
```

## Tests

```sh
npm test -w @wow-ui-designer/server
```

The tests use the real core when it's built (or its sources are there), else
a small stub (`test/stub`); `CORE_STUB=1` forces the stub. The stdio test
runs only after `npm run build`.
