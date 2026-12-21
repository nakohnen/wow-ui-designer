// Stand-in for @wow-ui-designer/core/png: a 1x1 PNG.
export async function renderPNG(_layout?: unknown, _opts?: unknown): Promise<Uint8Array> {
  return Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
}
