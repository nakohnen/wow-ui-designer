// Names that end up in file names and Lua code: layouts, widget ids and
// handlers. Only plain Lua identifiers are allowed, which also keeps every
// file name inside its folder (no slashes, dots or "..").

const LUA_KEYWORDS = new Set([
  "and", "break", "do", "else", "elseif", "end", "false", "for", "function",
  "if", "in", "local", "nil", "not", "or", "repeat", "return", "then", "true",
  "until", "while", "goto",
]);

export function isLuaIdentifier(name: unknown): name is string {
  return (
    typeof name === "string" &&
    name.length > 0 &&
    name.length <= 64 &&
    /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) &&
    !LUA_KEYWORDS.has(name)
  );
}

/** Throws a readable error when `name` can't be a layout name. */
export function checkLayoutName(name: unknown): string {
  if (!isLuaIdentifier(name)) {
    throw new UserError(
      `"${String(name)}" is not a valid layout name: use a Lua identifier ` +
        `(letters, digits and _, not starting with a digit, at most 64 characters, not a Lua keyword), e.g. "MainWindow".`,
      400,
    );
  }
  return name;
}

/** An error whose message is meant for the user or the model, with an HTTP status. */
export class UserError extends Error {
  constructor(
    message: string,
    public status = 400,
    public issues?: unknown[],
  ) {
    super(message);
    this.name = "UserError";
  }
}
