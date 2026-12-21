import { defineConfig } from "@playwright/test";

// The smoke test runs the built editor (vite preview) against an API mocked
// inside the test, so it needs neither the server nor a project folder.
const PORT = 4417;

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  outputDir: process.env.E2E_OUT ?? "test-results",
  use: { baseURL: `http://127.0.0.1:${PORT}`, viewport: { width: 1400, height: 860 } },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
  webServer: {
    command: `npx vite preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
  },
});
