import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:5180",
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: "python -m uvicorn app.main:app --host 127.0.0.1 --port 8110",
      cwd: "../backend",
      url: "http://127.0.0.1:8110/api/v1/health",
    },
    {
      command:
        "node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 5180",
      env: { URBANTWIN_API_ORIGIN: "http://127.0.0.1:8110" },
      url: "http://127.0.0.1:5180",
    },
  ],
});
