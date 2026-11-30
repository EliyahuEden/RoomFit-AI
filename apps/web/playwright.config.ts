/**
 * End-to-end tests run the real stack: a production web build, the real API,
 * real PostgreSQL (a separate throwaway database) and the local test sign-in
 * provider. Start the last two first: docker compose up -d --wait
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { defineConfig, devices } from "@playwright/test";

const API_PORT = 8110;
const WEB_PORT = 3110;
const root = fileURLToPath(new URL("../..", import.meta.url));

const venvPython = `${root}apps/api/.venv/${process.platform === "win32" ? "Scripts/python.exe" : "bin/python"}`;
const python = process.env.ROOMFIT_PYTHON ?? (existsSync(venvPython) ? venvPython : "python");

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: [["list"]],
  timeout: 60_000,
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "setup",
      testMatch: /auth\.setup\.ts/,
      use: { channel: process.env.PW_CHANNEL },
    },
    {
      name: "desktop",
      dependencies: ["setup"],
      // PW_CHANNEL=msedge or chrome uses an installed browser instead of Playwright's.
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 },
        channel: process.env.PW_CHANNEL, storageState: "e2e/.auth/ana.json" },
    },
  ],
  webServer: [
    {
      command: `"${python}" "${root}scripts/reset_e2e_db.py" && "${python}" -m uvicorn roomfit.main:create_app --factory --app-dir "${root}apps/api" --host 127.0.0.1 --port ${API_PORT}`,
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      reuseExistingServer: false,
      env: {
        ROOMFIT_ENV: "test",
        ROOMFIT_PUBLIC_URL: `http://localhost:${WEB_PORT}`,
        ROOMFIT_DATABASE_URL:
          process.env.ROOMFIT_E2E_DATABASE_URL ??
          "postgresql+psycopg://roomfit:roomfit_local_only@127.0.0.1:5433/roomfit_e2e",
      },
    },
    {
      command: `npx next build && npx next start --hostname 127.0.0.1 --port ${WEB_PORT}`,
      url: `http://127.0.0.1:${WEB_PORT}`,
      reuseExistingServer: false,
      timeout: 240_000,
      env: {
        ROOMFIT_API_ORIGIN: `http://127.0.0.1:${API_PORT}`,
        ROOMFIT_DIST_DIR: ".next-e2e",
        NEXT_TELEMETRY_DISABLED: "1",
      },
    },
  ],
});
