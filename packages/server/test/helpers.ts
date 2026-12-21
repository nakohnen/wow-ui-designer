// Shared bits for the tests: a fresh project folder under the system's temp folder.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function tempProject(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "wud-project-"));
}

export function wait(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Polls until `fn` returns something truthy, or fails after `ms`. */
export async function until<T>(fn: () => T | undefined | null | false, ms = 3000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) throw new Error("timed out waiting");
    await wait(20);
  }
}

export const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
