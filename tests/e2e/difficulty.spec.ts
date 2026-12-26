import { type Page } from "@playwright/test";

import { onOpenMainMenu } from "./fixtures/navigation";
import { expect, test } from "./test";

// The difficulty is part of the profile: it is chosen when a new save slot is
// created and persists to the save file, applying to the next level load.
// The test reloads the app and reopens the menu twice — under SwiftShader a
// single menu load can take ~20 s, so the budget matches the Empower smoke
// test's 180 s (the 60 s default timed out before the reload settled).
test.setTimeout(180_000);

const SAVE_STORAGE_KEY = "containment-layer-save-v1";

const openSettings = async (page: Page) => {
  await onOpenMainMenu(page);
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByText("General")).toBeVisible();
};

// Reads the active slot's difficulty straight out of the save file.
const readActiveDifficulty = async (page: Page) => {
  const raw = await page.evaluate(
    (key) => localStorage.getItem(key),
    SAVE_STORAGE_KEY
  );
  if (!raw) return null;
  const state = JSON.parse(raw).state as {
    activeSlot?: number;
    slots?: ({ difficulty?: string } | null)[];
  };
  const active = state.activeSlot ?? -1;
  return active >= 0 ? (state.slots?.[active]?.difficulty ?? null) : null;
};

const createProfile = async (page: Page, difficulty: string) => {
  await page.getByRole("button", { name: "Play" }).click();
  await expect(page.getByTestId("profile-screen")).toBeVisible();
  await page.getByTestId("profile-slot-0").click();
  await expect(page.getByTestId("profile-create-form")).toBeVisible();
  await page.getByTestId(`profile-difficulty-option-${difficulty}`).click();
  await page.getByTestId("profile-create-continue").click();
};

test("selects the difficulty in Settings and persists it", async ({
  page,
}) => {
  // The Settings difficulty select edits the active profile, so create one
  // first (a fresh save has no active slot).
  await onOpenMainMenu(page);
  await createProfile(page, "normal");
  await expect(page.getByRole("heading", { name: "Deploy" })).toBeVisible();
  // Back out to the menu, then open Settings.
  await page.locator('[data-slot="card-title"] button').first().click();
  await expect(page.getByRole("button", { name: "Play" })).toBeVisible();

  await openSettings(page);

  const select = page.getByTestId("difficulty-select");
  await expect(select).toBeVisible();
  await expect(select).toHaveValue("normal");

  await select.selectOption("hard");

  await expect
    .poll(() => readActiveDifficulty(page), { timeout: 5_000 })
    .toBe("hard");

  await page.reload();
  await openSettings(page);
  await expect(page.getByTestId("difficulty-select")).toHaveValue("hard");
});

test("creating a profile picks the difficulty and continues to the level picker", async ({
  page,
}) => {
  await onOpenMainMenu(page);

  await page.getByRole("button", { name: "Play" }).click();
  const screen = page.getByTestId("profile-screen");
  await expect(screen).toBeVisible();

  // The first slot is empty; pressing it opens the difficulty chooser.
  await page.getByTestId("profile-slot-0").click();
  const form = page.getByTestId("profile-create-form");
  await expect(form).toBeVisible();
  await expect(page.getByTestId("profile-difficulty-option-normal")).toHaveAttribute(
    "aria-checked",
    "true"
  );
  await expect(page.getByTestId("profile-difficulty-option-easy")).toHaveAttribute(
    "aria-checked",
    "false"
  );

  await page.getByTestId("profile-difficulty-option-easy").click();
  await expect(page.getByTestId("profile-difficulty-option-easy")).toHaveAttribute(
    "aria-checked",
    "true"
  );

  await page.getByTestId("profile-create-continue").click();
  await expect(page.getByRole("heading", { name: "Deploy" })).toBeVisible();

  // The chosen tier landed on the active profile's save file.
  await expect
    .poll(() => readActiveDifficulty(page), { timeout: 5_000 })
    .toBe("easy");
});

test("an existing profile can be selected and its difficulty persists", async ({
  page,
}) => {
  await onOpenMainMenu(page);
  await createProfile(page, "hard");
  await expect(page.getByRole("heading", { name: "Deploy" })).toBeVisible();

  // Back out to the menu, then reopen through Play: the profile is still
  // there and selecting it continues to the sector list.
  await page.locator('[data-slot="card-title"] button').first().click();
  await expect(page.getByRole("button", { name: "Play" })).toBeVisible();
  await page.getByRole("button", { name: "Play" }).click();
  await expect(page.getByTestId("profile-screen")).toBeVisible();
  await page.getByTestId("profile-slot-0").click();
  await expect(page.getByRole("heading", { name: "Deploy" })).toBeVisible();

  await expect
    .poll(() => readActiveDifficulty(page), { timeout: 5_000 })
    .toBe("hard");
});
