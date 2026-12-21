// The server as a library: the project store, the HTTP server and the MCP server.
export { ProjectStore, atomicWrite, checkShape, formatIssues } from "./store.js";
export type { ChangeEvent, ChangeSource, GenerateResult, GeneratedFile, LayoutState, LayoutSummary, ProjectConfig } from "./store.js";
export { serve, DEFAULT_EDITOR_DIR } from "./http.js";
export type { RunningServer, ServeOptions } from "./http.js";
export { createMcpServer, treeText } from "./mcp.js";
export { isLuaIdentifier, UserError } from "./names.js";
export { GUIDE } from "./guide.js";
