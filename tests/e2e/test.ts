import { expect, test as base } from "@playwright/test";
import type { Page } from "@playwright/test";

import { UPDATE_CHECK_STAND_DOWN_FLAG } from "../../src/core/pwa/updateCheck";
import { watchBrowserErrors } from "./fixtures/browserErrors";

// The PWA suite drives the real update flow on purpose; the stand-down flag is
// keyed on the port so the PWA suite keeps it.
const PWA_BASE_PORT = "5198";

// `__SIM_SPEED__` is read once at app boot, so the session advances the
// simulation 20× per wall second (sub-ticked, so nothing tunnels). The same
// fixture stands the boot-time PWA update check down for non-PWA suites;
// tests building their own page call `standDownUpdateCheck` directly.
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
  page: async ({ page, baseURL }, runWithPage) => {
    await page.addInitScript((speed) => {
      (window as { __SIM_SPEED__?: number }).__SIM_SPEED__ = speed;
    }, 20);
    await standDownUpdateCheck(page, baseURL);
    const stopWatching = watchBrowserErrors(page);
    try {
      await runWithPage(page);
    } finally {
      const errors = stopWatching();
      expect(errors, "Unexpected browser errors during the test").toEqual([]);
    }
  },
});

export { expect };
