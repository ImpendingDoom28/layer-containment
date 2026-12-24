import {
  onOpenGame,
  onOpenMainMenu,
  onWaitForMainMenuReady,
} from "./fixtures/navigation";
import { onPlaceMultipleBasicTowers } from "./fixtures/towerPlacement";
import { expect, test } from "./test";

test("returns to the main menu after editor round-trip", async ({ page }) => {
  await onOpenMainMenu(page);
  await onWaitForMainMenuReady(page);

  await page.getByRole("button", { name: "Level Creator" }).click();
  await expect(page.getByTestId("editor-canvas")).toBeVisible();

  await page.getByRole("button", { name: "Back to game" }).click();
  await expect(page).toHaveURL("/");
  await onWaitForMainMenuReady(page);
});

test("clears loading after invalid route redirect", async ({ page }) => {
  await page.goto("/does-not-exist");
  await expect(page).toHaveURL("/");
  await onWaitForMainMenuReady(page);
});

test("loads the main menu and enters gameplay HUD", async ({ page }) => {
  await onOpenMainMenu(page);

  await expect(page.getByRole("button", { name: "Play" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Level Creator" })
  ).toBeVisible();

  const favicon = page.locator('link[rel="icon"]');
  // Dev serves href="/logo.svg"; the production build rewrites it to "./logo.svg".
  await expect(favicon).toHaveAttribute("href", /\/?logo\.svg$/);
  await expect(
    async () => (await page.request.get("/logo.svg")).status()
  ).resolves.toBe(200);
});

test("shows the in-game HUD after starting a run", async ({ page }) => {
  test.setTimeout(90_000);
  await onOpenGame(page, { waitForTowerShop: true });

  await expect(
    page.getByRole("button", { name: /Basic Tower/i })
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Start next wave" })
  ).toBeVisible();
  await expect(page.getByText("Wave:")).toBeVisible();
  await expect(page.getByText("Empower Next Wave")).not.toBeVisible();
});

test("opens the Almanac from the main menu, switches tabs, and returns", async ({
  page,
}) => {
  test.setTimeout(90_000);

  await page.emulateMedia({ reducedMotion: "reduce" });

  await onOpenMainMenu(page);

  await page.getByRole("button", { name: "Almanac" }).click();

  await expect(page.getByRole("heading", { name: "Almanac" })).toBeVisible();
  await expect(page.getByRole("tablist")).toBeVisible();

  await expect(page.getByRole("tab", { name: "Enemies" })).toHaveAttribute(
    "aria-selected",
    "true"
  );

  await page.getByRole("tab", { name: "Towers" }).click();
  await expect(page.getByRole("tab", { name: "Towers" })).toHaveAttribute(
    "aria-selected",
    "true"
  );
  await expect(page.getByText("Basic Tower")).toBeVisible();
  await expect(page.getByText("Laser Tower")).toBeVisible();

  // Non-attacking towers omit attack-only stats.
  const relayCard = page
    .getByText("Relay Tower", { exact: true })
    .locator("xpath=ancestor::*[@data-slot='card'][1]");
  await expect(relayCard.getByText("Neighbor buff")).toBeVisible();
  await expect(relayCard.getByText("Fire Rate")).not.toBeVisible();

  await page.getByRole("tab", { name: "Upgrades" }).click();
  await expect(page.getByText("Armored")).toBeVisible();
  await expect(page.getByText("Regenerating")).toBeVisible();

  await page.getByRole("tab", { name: "Upgrades" }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("tab", { name: "Towers" })).toHaveAttribute(
    "aria-selected",
    "true"
  );
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("tab", { name: "Enemies" })).toHaveAttribute(
    "aria-selected",
    "true"
  );

  await page.locator('[data-slot="card-title"] button').first().click();

  await expect(page.getByRole("button", { name: "Almanac" })).toBeVisible();
});

test("opens Settings from the main menu and closes", async ({ page }) => {
  await onOpenMainMenu(page);

  await page.getByRole("button", { name: "Settings" }).click();

  await expect(page.getByText("Audio")).toBeVisible();
  await expect(page.getByText("General")).toBeVisible();
  await expect(page.getByText("Pause when tab is hidden")).toBeVisible();

  await page.locator('[data-slot="card-title"] button').first().click();

  await expect(page.getByRole("button", { name: "Play" })).toBeVisible();
});

test("shows all tower types in the shop after starting a run", async ({
  page,
}) => {
  await onOpenGame(page, { waitForTowerShop: true });

  await expect(page.getByRole("button", { name: /Slow Tower/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /BRL/i })).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Laser Tower/i })
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Relay Tower/i })
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Chain Lightning/i })
  ).toBeVisible();
});

test("shows the selected tower's info panel beside the shop", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await onOpenGame(page, { waitForTowerShop: true });

  const panel = page.getByTestId("tower-info-panel");
  await expect(panel).toBeHidden();

  await page.getByTestId("tower-basic").click();
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("Basic Tower");
  await expect(panel).toContainText("Fast firing single-target tower");

  // Selecting another tower swaps the info in place (no re-slide).
  await page.getByTestId("tower-slow").click();
  await expect(panel).toContainText("Slow Tower");
  await expect(panel).toContainText("Slows enemies on hit");

  // Deselecting (clicking the selected row again) slides the panel back
  // behind the shop.
  await page.getByTestId("tower-slow").click();
  await expect(panel).toBeHidden({ timeout: 5_000 });
});

test("rebinds a control in the Settings Controls section and remembers it", async ({
  page,
}) => {
  // CI runs on a GPU-less runner (SwiftShader), so this flow is slower.
  test.setTimeout(90_000);

  const settingsStorageKey = "containment-layer-settings-v1";

  await onOpenMainMenu(page);

  await page.getByRole("button", { name: "Settings" }).click();

  await expect(page.getByText("Controls")).toBeVisible();
  await expect(page.getByTestId("keybinding-row-cameraForward")).toContainText(
    "W"
  );
  await expect(page.getByTestId("keybinding-row-pause")).toContainText("Space");

  await expect(page.getByTestId("keybinding-row-toggleDebug")).toBeHidden();

  await page.getByTestId("keybinding-row-cameraForward").click();
  await expect(page.getByTestId("keybinding-row-cameraForward")).toContainText(
    "Press a key"
  );

  await page.keyboard.press("Escape");
  await expect(page.getByTestId("keybinding-row-cameraForward")).toContainText(
    "W"
  );

  await page.getByTestId("keybinding-row-cameraForward").click();
  await page.keyboard.press("i");
  await expect(page.getByTestId("keybinding-row-cameraForward")).toContainText(
    "I"
  );

  await page.locator('[data-slot="card-title"] button').first().click();
  await expect(page.getByRole("button", { name: "Play" })).toBeVisible();

  const persisted = await page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    return raw
      ? (JSON.parse(raw).state as { keybindings: Record<string, string> })
          ?.keybindings
      : null;
  }, settingsStorageKey);
  expect(persisted?.cameraForward).toBe("KeyI");

  await page.reload();
  await onOpenMainMenu(page);
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByTestId("keybinding-row-cameraForward")).toContainText(
    "I"
  );
});

test("opens the game menu from gameplay with Escape and resumes", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await onOpenGame(page, { waitForTowerShop: true });

  await page.keyboard.press("Escape");

  await expect(page.getByRole("heading", { name: "Game Menu" })).toBeVisible();

  await page.getByRole("button", { name: "Resume" }).click();

  await expect(page.getByRole("heading", { name: "Tower Shop" })).toBeVisible();
});

test("shows the level picker with Deploy before starting a level", async ({
  page,
}) => {
  await onOpenMainMenu(page);

  await page.getByRole("button", { name: "Play" }).click();

  // Play opens the profile (save slot) screen first; press the first empty
  // slot (which picks its difficulty) to continue into the sector list.
  await expect(page.getByTestId("profile-screen")).toBeVisible();
  await page.getByTestId("profile-slot-0").click();
  await expect(page.getByTestId("profile-create-form")).toBeVisible();
  await page.getByTestId("profile-create-continue").click();

  await expect(page.getByRole("heading", { name: "Deploy" })).toBeVisible();
  await expect(page.getByTestId("level-picker-level_1")).toBeVisible();
  await expect(page.getByTestId("level-picker-level_2")).toBeVisible();
  await expect(page.getByTestId("level-picker-level_3")).toBeVisible();
  await expect(page.getByTestId("level-picker-level_4")).toBeVisible();
});

test("shows Empower Next Wave after wave 1 completes and clears after pick", async ({
  page,
}) => {
  test.setTimeout(300_000);

  await onOpenGame(page, { waitForTowerShop: true });

  await onPlaceMultipleBasicTowers(page, [100, 50]);

  await page.getByRole("button", { name: "Start next wave" }).click();

  await expect(page.getByText("Empower Next Wave")).toBeVisible({
    timeout: 240_000,
  });

  const upgradeCards = page.getByRole("button", {
    name: /Armored|Swift|Unstoppable|Regenerating/,
  });
  const cardCount = await upgradeCards.count();
  expect(cardCount).toBeGreaterThan(0);
  for (let i = 0; i < cardCount; i++) {
    const cardText = await upgradeCards.nth(i).innerText();
    expect((cardText.match(/gold this pick/g) ?? []).length).toBe(1);
  }

  await upgradeCards.first().click();

  await expect(page.getByText("Empower Next Wave")).toBeHidden();
});

test("lists the picked upgrade in the game stats panel and opens its modal", async ({
  page,
}) => {
  test.setTimeout(300_000);

  await onOpenGame(page, { waitForTowerShop: true });

  await onPlaceMultipleBasicTowers(page, [100, 50]);

  await page.getByRole("button", { name: "Start next wave" }).click();

  await expect(page.getByText("Empower Next Wave")).toBeVisible({
    timeout: 240_000,
  });

  const firstCard = page
    .getByRole("button", { name: /Armored|Swift|Unstoppable|Regenerating/ })
    .first();
  const nameMatch = (await firstCard.innerText()).match(
    /Armored|Swift|Unstoppable|Regenerating|Reinforcements/
  );
  const pickedName = nameMatch?.[0] ?? "";
  await firstCard.click();

  await expect(page.getByText("Empower Next Wave")).toBeHidden();

  const upgradesButton = page.getByTestId("upgrades-button");
  await expect(upgradesButton).toBeVisible();
  await expect(upgradesButton).toBeEnabled();

  await upgradesButton.click();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  // A hidden Radix h2 duplicates the title.
  await expect(dialog.locator("h4", { hasText: "Enemy upgrades" })).toBeVisible();
  await expect(dialog.getByText(pickedName)).toBeVisible();

  await dialog.getByRole("button", { name: "Got it" }).click();
  await expect(dialog).toBeHidden();
});
