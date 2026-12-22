import { type Page } from "@playwright/test";

import { onOpenMainMenu } from "./fixtures/navigation";
import { expect, test } from "./test";

// Settings → General and the level picker both expose the difficulty tier
// (Easy / Normal / Hard). The choice is global: it persists to the settings
// store and applies to the next level load, not the current run.

// The settings side panel and the level picker's scene render are wall-bound
// on the GPU-less CI runner (SwiftShader); the file-wide budget matches the
// sibling specs (see .agents/smoke-test-handoff.md).
test.setTimeout(60_000);

const SETTINGS_STORAGE_KEY = "containment-layer-settings-v1";

const openSettings = async (page: Page) => {
  await onOpenMainMenu(page);
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByText("General")).toBeVisible();
};

const readDifficulty = async (page: Page) => {
  const raw = await page.evaluate(
    (key) => localStorage.getItem(key),
    SETTINGS_STORAGE_KEY
  );
  return raw
    ? (JSON.parse(raw).state as { difficulty?: string })?.difficulty
    : null;
};

test("selects the difficulty in Settings and persists it", async ({
  page,
}) => {
  await openSettings(page);

  const select = page.getByTestId("difficulty-select");
  await expect(select).toBeVisible();
  await expect(select).toHaveValue("normal");

  await select.selectOption("hard");

  // The choice persists to the settings store.
  await expect
    .poll(() => readDifficulty(page), { timeout: 5_000 })
    .toBe("hard");

  // After a reload the saved tier is applied before first render.
  await page.reload();
  await openSettings(page);
  await expect(page.getByTestId("difficulty-select")).toHaveValue("hard");
});

test("the level picker shows the difficulty selector and shares the store", async ({
  page,
}) => {
  await onOpenMainMenu(page);

  // Pre-select Hard in Settings first: the picker must reflect it.
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByText("General")).toBeVisible();
  await page.getByTestId("difficulty-select").selectOption("hard");
  await page.locator('[data-slot="card-title"] button').first().click();

  await page.getByRole("button", { name: "Play" }).click();
  await expect(page.getByRole("heading", { name: "Deploy" })).toBeVisible();

  const selector = page.getByTestId("difficulty-selector");
  await expect(selector).toBeVisible();
  await expect(page.getByTestId("difficulty-option-hard")).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  await expect(page.getByTestId("difficulty-option-easy")).toHaveAttribute(
    "aria-pressed",
    "false"
  );

  // Picking Easy in the picker updates the shared store.
  await page.getByTestId("difficulty-option-easy").click();
  await expect(page.getByTestId("difficulty-option-easy")).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  await expect
    .poll(() => readDifficulty(page), { timeout: 5_000 })
    .toBe("easy");
});