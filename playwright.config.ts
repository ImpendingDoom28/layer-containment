import { defineConfig, devices } from "@playwright/test";

import {
  CI_EXPECT_TIMEOUT_MS,
  CI_TEST_TIMEOUT_MS,
  SWIFTSHADER_ARGS,
  isCi,
  useSwiftShader,
} from "./tests/e2e/ciOptions";

const baseURL =
  process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:5173";

// Vite's default port matches the default baseURL; when PLAYWRIGHT_BASE_URL
// points elsewhere, start the dev server on the same port so the webServer
// readiness check (url: baseURL) resolves. In CI the `build` job already
// produced `dist/` (downloaded as an artifact), so serve it with `preview`
// instead — the dev server's on-demand transforms are a big share of each
// page load on the SwiftShader runner.
const serverCommand = process.env.CI
  ? `npm run preview -- --port ${new URL(baseURL).port} --strictPort`
  : new URL(baseURL).port
    ? `npm run dev -- --port ${new URL(baseURL).port}`
    : "npm run dev";

export default defineConfig({
  testDir: "./tests/e2e",
  // The stress scene has its own Playwright config (stress/playwright.config.ts)
  // and dev server on port 5174, so it is excluded from the default suite. The
  // PWA suite (pwa/playwright.config.ts) needs a production build, so it is
  // excluded here as well.
  // The flaky canvas-gated specs below are disabled on CI until their
  // SwiftShader stalls are fixed: on the GPU-less runners they time out,
  // burn all CI retries, and drag the whole shard job (20–30 min) into a red
  // check. They still run locally (and with PLAYWRIGHT_SWIFTSHADER=1), so the
  // coverage is not lost — only the CI noise and the wasted retry budget are.
  // See docs/ci-failure-analysis-2026-11-22-2026-12-05.md for the failure
  // history and tests/e2e/known-failures.json for the per-test baseline.
  testIgnore: [
    /stress\.spec\.ts$/,
    /pwa\.spec\.ts$/,
    ...(process.env.CI
      ? [
          /gameplay\.spec\.ts$/,
          /controlSchemes\.spec\.ts$/,
          /controlsIntro\.spec\.ts$/,
          /difficulty\.spec\.ts$/,
        ]
      : []),
  ],
  forbidOnly: isCi,
  retries: isCi ? 2 : useSwiftShader ? 1 : 0,
  // Software GL is serialized to avoid cross-worker shader-compile stalls;
  // otherwise the parallelism is the env's (default 50%).
  workers: isCi
    ? 1
    : useSwiftShader
      ? 1
      : (process.env.PLAYWRIGHT_WORKERS ?? "50%"),
  reporter: isCi ? "html" : "list",
  // Software GL makes each WebGL canvas load ~20 s (a test may load two), so
  // the 30 s test / 5 s expect defaults are far too tight.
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
    command: serverCommand,
    url: baseURL,
    // Locally a dev server may already be running; on CI a stale one would
    // serve a build that is not the one the `build` job verified.
    reuseExistingServer: !process.env.CI,
    stdout: "pipe",
    stderr: "pipe",
    timeout: 120_000,
  },
});
