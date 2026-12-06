import path from "path";
import { defineConfig, devices } from "@playwright/test";

import {
  CI_EXPECT_TIMEOUT_MS,
  CI_TEST_TIMEOUT_MS,
  SWIFTSHADER_ARGS,
  isCi,
  useSwiftShader,
} from "../tests/e2e/ciOptions";

/**
 * Playwright config for the PWA e2e suite.
 *
 * The service worker only registers in a production build on a secure
 * origin, so this suite runs against `vite preview` (the built output)
 * instead of the dev server that the default suite uses. Locally it builds
 * first; on CI the `build` job already produced `dist/` (downloaded as an
 * artifact), so only `preview` runs. Port 5198 keeps it clear of the dev
 * server (5173) and the stress scene (5174).
 */
const baseURL = "http://localhost:5198";
const repoRoot = path.resolve(import.meta.dirname, "..");

export default defineConfig({
  testDir: path.join(repoRoot, "tests", "e2e"),
  testMatch: /pwa\.spec\.ts$/,
  forbidOnly: isCi,
  retries: isCi ? 1 : 0,
  workers: isCi ? 1 : "50%",
  reporter: isCi ? "html" : "list",
  // The app renders WebGL: on CI's GPU-less runners the default hardware
  // context never resolves, so the app stalls at "Preparing graphics…" and
  // every canvas-gated test fails — software rendering (SwiftShader) is
  // required. The PWA suite loads a canvas per test, so it gets the same
  // raised budgets as the default suite.
  ...(useSwiftShader
    ? {
        timeout: CI_TEST_TIMEOUT_MS,
        expect: {
          timeout: CI_EXPECT_TIMEOUT_MS,
        },
      }
    : {}),
  use: {
    baseURL,
    trace: "on-first-retry",
    viewport: {
      width: 1280,
      height: 720,
    },
    launchOptions: {
      args: useSwiftShader ? SWIFTSHADER_ARGS : [],
    },
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: {
          width: 1280,
          height: 720,
        },
      },
    },
  ],
  webServer: {
    // Locally the build is idempotent and fast (~1s); on CI the `build`
    // job's `dist/` artifact is already in place, so previewing alone
    // avoids a second full build.
    command: isCi
      ? "npm run preview -- --port 5198 --strictPort"
      : "npm run build && npm run preview -- --port 5198 --strictPort",
    cwd: repoRoot,
    url: baseURL,
    // A preview already on 5198 would serve a stale build; fail instead.
    reuseExistingServer: false,
    stdout: "pipe",
    stderr: "pipe",
    timeout: 180_000,
  },
});
