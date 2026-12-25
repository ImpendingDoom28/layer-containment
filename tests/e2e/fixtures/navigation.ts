import { expect, type Page } from "@playwright/test";

export const CONTROLS_INTRO_SEEN_KEY = "containment-layer-controls-intro-seen";

type OnOpenGameOptions = {
  waitForTowerShop?: boolean;
  /** Defaults true so the first-run modal doesn't interrupt in-game tests. */
  skipControlsIntro?: boolean;
};

// Real readiness signal instead of a fixed sleep; 60s budget for GPU-less CI
// (SwiftShader), where the shader-gate takes well over 2s.
export const onWaitForMainMenuReady = async (page: Page) => {
  const intro = page.getByTestId("main-menu-intro");
  const play = page.getByRole("button", { name: "Play" });
  // The title screen mounts once the game is ready; a player who already
  // finished the intro (e.g. returning from the editor) goes straight to the
  // menu, so wait for either.
  await expect(intro.or(play)).toBeVisible({ timeout: 60_000 });
  // The title screen shows over the planet; any key dismisses it and starts
  // the camera flight, after which the menu HUD appears.
  if (await intro.isVisible().catch(() => false)) {
    await page.keyboard.press("Space");
    await expect(intro).toBeHidden({ timeout: 30_000 });
  }
  await expect(play).toBeVisible({ timeout: 60_000 });
};

export const onOpenMainMenu = async (page: Page) => {
  await page.goto("/");
  await onWaitForMainMenuReady(page);
  // Synthetic mousedown (a real click is flaky mid-entrance-transition on a
  // pointer-events-none layer, so Playwright retries until timeout).
  await page.evaluate(() => {
    window.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  });
};

export const onOpenGame = async (
  page: Page,
  options: OnOpenGameOptions = {}
) => {
  const { waitForTowerShop = false, skipControlsIntro = true } = options;
  if (skipControlsIntro) {
    await page.addInitScript((key) => {
      localStorage.setItem(key, "1");
    }, CONTROLS_INTRO_SEEN_KEY);
  }
  await onOpenMainMenu(page);
  await page.getByRole("button", { name: "Play" }).click();
  // Play opens the profile (save slot) screen first; press the first empty
  // slot (which picks its difficulty) to continue into the sector list.
  await expect(page.getByTestId("profile-screen")).toBeVisible();
  await page.getByTestId("profile-slot-0").click();
  await expect(page.getByTestId("profile-create-form")).toBeVisible();
  await page.getByTestId("profile-create-continue").click();
  await expect(page.getByRole("heading", { name: "Deploy" })).toBeVisible();
  await page.getByTestId("level-picker-level_1").click();
  if (waitForTowerShop) {
    // 20s was too tight for a cold render on the GPU-less CI runner.
    await expect(page.getByRole("heading", { name: "Tower Shop" })).toBeVisible(
      { timeout: 60_000 }
    );
  }
};

// Clears the intro flag so the first-run modal is guaranteed to appear.
export const onOpenGameOnFirstRun = async (page: Page) => {
  await page.addInitScript((key) => {
    localStorage.removeItem(key);
  }, CONTROLS_INTRO_SEEN_KEY);
  await onOpenMainMenu(page);
  await page.getByRole("button", { name: "Play" }).click();
  await expect(page.getByTestId("profile-screen")).toBeVisible();
  await page.getByTestId("profile-slot-0").click();
  await expect(page.getByTestId("profile-create-form")).toBeVisible();
  await page.getByTestId("profile-create-continue").click();
  await expect(page.getByRole("heading", { name: "Deploy" })).toBeVisible();
  await page.getByTestId("level-picker-level_1").click();
};

export const onOpenEditor = async (page: Page) => {
  await page.goto("/editor");

  await expect(page.getByTestId("editor-canvas")).toBeVisible({
    timeout: 20_000,
  });

  await expect(page.getByText("Loading editor...")).not.toBeVisible({
    timeout: 20_000,
  });
};

export const onOpenTestingLevel = async (page: Page) => {
  await page.goto("/testing-level");

  await expect(page.getByTestId("testing-level-canvas")).toBeVisible({
    timeout: 20_000,
  });

  await expect(page.getByTestId("hud-loading")).not.toBeVisible({
    timeout: 20_000,
  });
};
