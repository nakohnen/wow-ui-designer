#!/usr/bin/env node
// wow-ui-designer serve --project <folder> [--port 4410] [--editor <dir>]
// wow-ui-designer mcp --project <folder>

import path from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { serve } from "./http.js";
import { createMcpServer } from "./mcp.js";
import { ProjectStore } from "./store.js";
import { VERSION } from "./version.js";

const USAGE = `WoW UI Designer ${VERSION}

Usage:
  wow-ui-designer serve --project <folder> [--port 4410] [--editor <dir>]
      The editor in the browser, its JSON API, live updates, and MCP over
      Streamable HTTP at /mcp. Listens on 127.0.0.1 only.
  wow-ui-designer mcp --project <folder>
      The MCP server over stdio, for an LLM client to start.

The project folder holds <name>.layout.json files and an optional
designer.json: { "output": "../MyAddon/UI" } (where generated Lua goes).`;

function parseArgs(argv: string[]): { command?: string; flags: Record<string, string> } {
  const flags: Record<string, string> = {};
  let command: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq > 0) flags[a.slice(2, eq)] = a.slice(eq + 1);
      else if (i + 1 < argv.length && !argv[i + 1].startsWith("--")) flags[a.slice(2)] = argv[++i];
      else flags[a.slice(2)] = "true";
    } else if (!command) command = a;
  }
  return { command, flags };
}

async function main(): Promise<void> {
  const { command, flags } = parseArgs(process.argv.slice(2));
  if (!command || flags.help || command === "help") {
    console.log(USAGE);
    return;
  }
  if (command === "version" || flags.version) {
    console.log(VERSION);
    return;
  }
  if (command !== "serve" && command !== "mcp") {
    console.error(`Unknown command "${command}".\n\n${USAGE}`);
    process.exitCode = 2;
    return;
  }
  const project = path.resolve(flags.project ?? process.cwd());
  const store = new ProjectStore(project);

  if (command === "mcp") {
    // stdout belongs to the protocol: messages go to stderr.
    const server = createMcpServer(store);
    await server.connect(new StdioServerTransport());
    console.error(`WoW UI Designer MCP server (stdio) on ${project}`);
    return;
  }

  const port = flags.port !== undefined ? Number(flags.port) : 4410;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error(`--port must be a port number, not "${flags.port}".`);
    process.exitCode = 2;
    return;
  }
  const running = await serve(store, {
    port,
    editorDir: flags.editor ? path.resolve(flags.editor) : undefined,
    log: (line) => console.log(`[${new Date().toLocaleTimeString()}] ${line}`),
  });
  console.log(`WoW UI Designer on ${running.url}  (project ${project})`);
  console.log(`MCP over Streamable HTTP: ${running.url}/mcp`);
  const stop = () => {
    void running.close().then(() => process.exit(0));
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
