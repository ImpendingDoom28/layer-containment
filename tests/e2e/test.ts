import { expect, test as base } from "@playwright/test";
import type { Page } from "@playwright/test";

import { UPDATE_CHECK_STAND_DOWN_FLAG } from "../../src/core/pwa/updateCheck";

// The PWA suite (pwa/playwright.config.ts) serves the app from a fixed port
// (5198) and drives the real service-worker update flow on purpose; every
// other suite in this directory (the main e2e run, the stress scene) serves
// from the dev/preview port. The stand-down flag is set for those suites only,
// keyed on the port, so the PWA suite keeps exercising the update flow while
// the others stop racing it.
const PWA_BASE_PORT = "5198";

// Fast-forward the game simulation for the e2e suite. The wave-completion tests
// are bound by *simulation* time — a wave must be traversed by the enemies
// before it can clear — which on the GPU-less CI runner (SwiftShader) means tens
// of seconds of wall time per test. `__SIM_SPEED__` is read once at app boot
// (see `src/core/flags/simSpeed.ts`); this init script sets it before any page
// script runs, so the session advances the simulation 20× per wall second
// (sub-ticked in `GameSessionSystem`, so nothing tunnels). The override runs
// for every page via the `page` fixture, before the test's first navigation.
//
// The sim cost is a fixed amount per wall second (frame-rate independent — see
// the sub-tick loop), and the menu load ("Preparing graphics") is wall-bound
// and unaffected, so this mostly shrinks the two wave tests and the flake
// retries they forced. Non-wave tests are unaffected (the menu, settings,
// editor and the frozen testing-level scene are not sim-bound).
//
// The same fixture stands the app's boot-time PWA update check down for the
// non-PWA suites: the service worker would otherwise re-fetch the whole app
// shell (~50 `?src=fresh` requests) while the page renders its first WebGL
// canvas, and on a GPU-less CI runner that precache starves the render and
// stalls the test's own `page.reload()` for 15-25s (the e2e suite's dominant
// flake — see `src/core/pwa/updateCheck.ts`).
//
// Tests that build their own context/page (which bypass the `page` fixture)
// call `standDownUpdateCheck` directly so they don't miss the flag.
export const standDownUpdateCheck = async (
  page: Page,
  baseURL: string | undefined,
): Promise<void> => {
  if (baseURL && new URL(baseURL).port === PWA_BASE_PORT) return;
  await page.addInitScript((flag) => {
    (window as unknown as Record<string, unknown>)[flag] = true;
  }, UPDATE_CHECK_STAND_DOWN_FLAG);
};

export const test = base.extend({
  page: async ({ page, baseURL }, use) => {
    await page.addInitScript((speed) => {
      (window as { __SIM_SPEED__?: number }).__SIM_SPEED__ = speed;
    }, 20);
    await standDownUpdateCheck(page, baseURL);
    await use(page);
  },
});

export { expect };
