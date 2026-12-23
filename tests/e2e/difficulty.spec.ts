import { type Page } from "@playwright/test";

import { onOpenMainMenu } from "./fixtures/navigation";
import { expect, test } from "./test";

// The choice is global: it persists to the save file and applies to the next
// level load.
test.setTimeout(60_000);

const SAVE_STORAGE_KEY = "containment-layer-save-v1";

const openSettings = async (page: Page) => {
  await onOpenMainMenu(page);
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByText("General")).toBeVisible();
};

const readDifficulty = async (page: Page) => {
  const raw = await page.evaluate(
    (key) => localStorage.getItem(key),
    SAVE_STORAGE_KEY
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

test("the difficulty screen sets the tier and continues to the level picker", async ({
  page,
}) => {
  await onOpenMainMenu(page);

  await page.getByRole("button", { name: "Play" }).click();

  const screen = page.getByTestId("difficulty-screen");
  await expect(screen).toBeVisible();
  await expect(page.getByTestId("difficulty-option-normal")).toHaveAttribute(
    "aria-checked",
    "true"
  );
  await expect(page.getByTestId("difficulty-option-easy")).toHaveAttribute(
    "aria-checked",
    "false"
  );

  await page.getByTestId("difficulty-option-easy").click();
  await expect(page.getByTestId("difficulty-option-easy")).toHaveAttribute(
    "aria-checked",
    "true"
  );
  await expect
    .poll(() => readDifficulty(page), { timeout: 5_000 })
    .toBe("easy");

  await page.getByTestId("difficulty-continue").click();
  await expect(page.getByRole("heading", { name: "Deploy" })).toBeVisible();

  // Back out to the menu, then reopen through Play: the saved tier is still
  // selected on the difficulty screen.
  await page.locator('[data-slot="card-title"] button').first().click();
  await expect(page.getByRole("button", { name: "Play" })).toBeVisible();
  await page.getByRole("button", { name: "Play" }).click();
  await expect(screen).toBeVisible();
  await expect(page.getByTestId("difficulty-option-easy")).toHaveAttribute(
    "aria-checked",
    "true"
  );
});