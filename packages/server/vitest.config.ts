// Tests run against the real core when it's there (built, or its sources),
// else against a small stub in test/stub. CORE_STUB=1 forces the stub.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const here = path.dirname(fileURLToPath(import.meta.url));
const coreDir = path.resolve(here, "../core");
const useStub =
  process.env.CORE_STUB === "1" ||
  !(fs.existsSync(path.join(coreDir, "dist/index.js")) || fs.existsSync(path.join(coreDir, "src/index.ts")));
const realFromSrc = !fs.existsSync(path.join(coreDir, "dist/index.js"));

const alias = useStub
  ? [
      { find: /^@wow-ui-designer\/core\/png$/, replacement: path.join(here, "test/stub/png.ts") },
      { find: /^@wow-ui-designer\/core$/, replacement: path.join(here, "test/stub/core.ts") },
    ]
  : realFromSrc
    ? [
        { find: /^@wow-ui-designer\/core\/png$/, replacement: path.join(coreDir, "src/png.ts") },
        { find: /^@wow-ui-designer\/core$/, replacement: path.join(coreDir, "src/index.ts") },
      ]
    : [];

if (useStub) console.log("[server tests] using the core stub");

export default defineConfig({
  resolve: { alias },
  test: { testTimeout: 20000, fileParallelism: false },
});
