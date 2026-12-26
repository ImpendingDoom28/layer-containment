import { type Page } from "@playwright/test";

import { onOpenGame, onOpenMainMenu } from "./fixtures/navigation";
import { expect, test } from "./test";

// Headroom so a slow first navigation doesn't read as a regression. Under
// SwiftShader a single menu load can take ~20s and these tests open the menu
// repeatedly, so the budget matches the difficulty spec's 180s.
test.setTimeout(180_000);


const SETTINGS_STORAGE_KEY = "containment-layer-settings-v1";

const openSettings = async (page: Page) => {
  await onOpenMainMenu(page);
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByText("Controls")).toBeVisible();
};

const selectScheme = async (page: Page, scheme: "keyboard" | "mobile") => {
  await page
    .getByTestId("control-scheme-select")
    .selectOption({ label: scheme === "keyboard" ? "Keyboard" : "Touch (mobile)" });
};

const readScheme = async (page: Page) => {
  const raw = await page.evaluate((key) => localStorage.getItem(key), SETTINGS_STORAGE_KEY);
  return raw ? (JSON.parse(raw).state as { controlScheme?: string })?.controlScheme : null;
};

test("shows the control scheme switcher in Settings and applies the mobile preset", async ({
  page,
}) => {
  await openSettings(page);

  const select = page.getByTestId("control-scheme-select");
  await expect(select).toBeVisible();
  await expect(select).toHaveValue("keyboard");

  await selectScheme(page, "mobile");

  await expect(page.getByTestId("keybinding-row-cameraForward")).toContainText("8");
  await expect(page.getByTestId("keybinding-row-cameraBackward")).toContainText("2");
  await expect(page.getByTestId("keybinding-row-cameraLeft")).toContainText("4");
  await expect(page.getByTestId("keybinding-row-cameraRight")).toContainText("6");

  await expect
    .poll(() => readScheme(page), { timeout: 5_000 })
    .toBe("mobile");

  await page.reload();
  await openSettings(page);
  await expect(page.getByTestId("control-scheme-select")).toHaveValue("mobile");
  await expect(page.getByTestId("keybinding-row-cameraForward")).toContainText("8");
});

test("switches back to the keyboard preset and remembers it", async ({ page }) => {
  await openSettings(page);

  await selectScheme(page, "mobile");
  await expect(page.getByTestId("keybinding-row-cameraForward")).toContainText("8");

  await selectScheme(page, "keyboard");
  await expect(page.getByTestId("keybinding-row-cameraForward")).toContainText("W");
  await expect
    .poll(() => readScheme(page), { timeout: 5_000 })
    .toBe("keyboard");
});

test("keeps per-key rebinding after a scheme switch", async ({ page }) => {
  await openSettings(page);

  await selectScheme(page, "mobile");
  await page.getByTestId("keybinding-row-cameraForward").click();
  await expect(page.getByTestId("keybinding-row-cameraForward")).toContainText(
    "Press a key"
  );
  await page.keyboard.press("8");
  await expect(page.getByTestId("keybinding-row-cameraForward")).toContainText("8");

  await page.getByTestId("keybinding-row-cameraLeft").click();
  await page.keyboard.press("q");
  await expect(page.getByTestId("keybinding-row-cameraLeft")).toContainText("Q");

  await page.getByRole("button", { name: "Reset" }).click();
  await expect(page.getByTestId("keybinding-row-cameraLeft")).toContainText("4");
  await expect(page.getByTestId("keybinding-row-cameraForward")).toContainText("8");
});

test("shows the on-screen D-pad on mobile with the mobile scheme", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });

  await page.addInitScript(() => {
    localStorage.setItem(
      "containment-layer-controls-intro-seen",
      "1"
    );
  });
  await onOpenGame(page);
  await expect(page.getByTestId("tower-shop")).toBeVisible({ timeout: 20_000 });

  await expect(page.getByTestId("mobile-dpad")).toBeHidden();

  await openInGameSettings(page);
  await selectScheme(page, "mobile");
  await closeInGameMenu(page);

  await expect(page.getByTestId("mobile-dpad")).toBeVisible();
  for (const move of ["forward", "backward", "left", "right"]) {
    await expect(page.getByTestId(`mobile-dpad-${move}`)).toBeVisible();
  }

  // The D-pad sits on the right, above the shop bar.
  const dpad = await page.getByTestId("mobile-dpad").boundingBox();
  const shop = await page.getByTestId("tower-shop").boundingBox();
  expect(dpad).not.toBeNull();
  expect(shop).not.toBeNull();

  expect(dpad!.y).toBeGreaterThan(667 * 0.5);
  expect(dpad!.y).toBeLessThan(shop!.y);

  expect(dpad!.x + dpad!.width / 2).toBeGreaterThan(375 / 2);
});

const openInGameSettings = async (page: Page) => {
  await page.getByTestId("mobile-menu-button").click();
  await expect(page.getByRole("heading", { name: "Game Menu" })).toBeVisible();
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByText("Controls")).toBeVisible();
};

const closeInGameMenu = async (page: Page) => {
  await page.locator('[data-slot="card-title"] button').first().click();
  await page.getByRole("button", { name: "Continue" }).click();
  // No explicit timeout: it would replace the config's SwiftShader budget.
  await expect(page.getByRole("heading", { name: "Game Menu" })).toBeHidden();
};

test("hides the D-pad when switching back to the keyboard scheme on mobile", async ({
  page,
}) => {
  // No explicit timeout: the file-level 180 s budget covers the two
  // open-game flows on SwiftShader.
  await page.setViewportSize({ width: 375, height: 667 });
  await page.addInitScript(() => {
    localStorage.setItem("containment-layer-controls-intro-seen", "1");
  });
  await onOpenGame(page);
  await expect(page.getByTestId("tower-shop")).toBeVisible({ timeout: 20_000 });

  await openInGameSettings(page);
  await selectScheme(page, "mobile");
  await closeInGameMenu(page);
  await expect(page.getByTestId("mobile-dpad")).toBeVisible();

  await openInGameSettings(page);
  await selectScheme(page, "keyboard");
  await closeInGameMenu(page);
  await expect(page.getByTestId("mobile-dpad")).toBeHidden();
});
