import { type Page } from "@playwright/test";

import { onOpenMainMenu } from "./fixtures/navigation";
import { expect, test } from "./test";

// The choice is global: it persists to the settings store and applies to the
// next level load.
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

  await expect
    .poll(() => readDifficulty(page), { timeout: 5_000 })
    .toBe("hard");

  await page.reload();
  await openSettings(page);
  await expect(page.getByTestId("difficulty-select")).toHaveValue("hard");
});

test("the level picker shows the difficulty selector and shares the store", async ({
  page,
}) => {
  await onOpenMainMenu(page);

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

  await page.getByTestId("difficulty-option-easy").click();
  await expect(page.getByTestId("difficulty-option-easy")).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  await expect
    .poll(() => readDifficulty(page), { timeout: 5_000 })
    .toBe("easy");
});
