import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:14679";
export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  webServer: {
    command: "node server/index.ts",
    env: { PORT: "14679", HOST: "127.0.0.1", DATABASE_PATH: ":memory:", PUBLIC_ORIGIN: baseURL },
    url: baseURL + "/healthz",
    reuseExistingServer: false,
  },
  use: { baseURL, viewport: { width: 1366, height: 768 } },
});
