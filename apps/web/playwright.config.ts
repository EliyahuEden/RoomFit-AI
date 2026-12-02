/**
 * End-to-end tests run the real stack: a production web build, the real API,
 * real PostgreSQL (a separate throwaway database), the local photo storage and
 * the local test sign-in provider. Start those first: docker compose up -d --wait
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { defineConfig, devices } from "@playwright/test";

const API_PORT = 8110;
const WEB_PORT = 3110;
// A local stand-in for the model API. No real model is ever called by these tests.
const STUB_MODEL_PORT = 8111;
const root = fileURLToPath(new URL("../..", import.meta.url));
// Shared by the web server and the API, as in production. A test value.
const PROXY_SECRET = "e2e-proxy-secret-not-used-anywhere-real";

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
      command: `"${python}" -m tests.agent.stub_server ${STUB_MODEL_PORT}`,
      cwd: `${root}apps/api`,
      url: `http://127.0.0.1:${STUB_MODEL_PORT}`,
      reuseExistingServer: false,
    },
    {
      command: `"${python}" "${root}scripts/reset_e2e_db.py" && "${python}" -m uvicorn roomfit.main:create_app --factory --app-dir "${root}apps/api" --host 127.0.0.1 --port ${API_PORT}`,
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      reuseExistingServer: false,
      env: {
        ROOMFIT_ENV: "test",
        // The whole suite comes from one address, which outgrew the per-address
        // limit meant for one visitor (tests failed with "Too many requests").
        // The limits are tested on their own in tests/api/test_rate_limits.py,
        // and config.py refuses to serve the public with them off.
        ROOMFIT_RATE_LIMITS: "false",
        // The real model client, pointed at the stub. The key is fake. Every
        // value is set here so nothing from the machine's own setup is used.
        ROOMFIT_LLM_PROVIDER: "anthropic",
        ROOMFIT_LLM_API_KEY: "stub-key-not-a-real-credential",
        ROOMFIT_LLM_BASE_URL: `http://127.0.0.1:${STUB_MODEL_PORT}`,
        ROOMFIT_LLM_MODEL: "claude-opus-5-5",
        // Room suggestions use the labelled test service: a fixed room, no network.
        ROOMFIT_ROOM_VISION_PROVIDER: "fixture",
        ROOMFIT_LLM_MONTHLY_COST_CAP_USD: "100",
        ROOMFIT_LLM_USER_DAILY_COST_CAP_USD: "100",
        ROOMFIT_LLM_USER_DAILY_RUNS: "200",
        ROOMFIT_PUBLIC_URL: `http://localhost:${WEB_PORT}`,
        // Photos go to their own bucket in the local storage; jobs run in the API.
        ROOMFIT_STORAGE_BUCKET: "roomfit-photos-e2e",
        ROOMFIT_JOBS_IN_PROCESS: "true",
        ROOMFIT_PROXY_SECRET: PROXY_SECRET,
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
        ROOMFIT_PROXY_SECRET: PROXY_SECRET,
        NEXT_TELEMETRY_DISABLED: "1",
      },
    },
  ],
});
