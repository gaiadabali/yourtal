import { defineConfig, devices } from "@playwright/test";
import { playwrightPort } from "./playwright-port";

const port = playwrightPort(7);

/**
 * GOD apps (2026-12-08): Log in and Sign up as a popup window, against a production build. Needs
 * no API: the spec drives the window to `/auth/popup-done` itself, the way a finished sign-in
 * ends there, and stands in for the Spambank website with a routed page on its real origin.
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: "auth-popup.spec.ts",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env["CI"],
  retries: process.env["CI"] ? 1 : 0,
  reporter: process.env["CI"] ? "github" : "list",
  use: { baseURL: `http://127.0.0.1:${port}`, trace: "retain-on-failure" },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        ...(process.env["PW_CHANNEL"] ? { channel: process.env["PW_CHANNEL"] } : {}),
      },
    },
  ],
  webServer: {
    command: process.env["AUTH_POPUP_SKIP_BUILD"]
      ? `pnpm start --port ${port}`
      : `pnpm build && pnpm start --port ${port}`,
    url: `http://127.0.0.1:${port}/login`,
    reuseExistingServer: !process.env["CI"],
    timeout: 600_000,
  },
});
