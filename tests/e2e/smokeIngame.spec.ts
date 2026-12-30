import { onOpenGame, onOpenMainMenu } from "./fixtures/navigation";
import { expect, test } from "./test";

// In-game smoke tests, split out of `smoke.spec.ts` so no single spec file
// dominates a CI shard — Playwright shards by whole spec files, so an
// oversized file cannot be balanced. The two heaviest gameplay tests live in
// `smokeGameplay.spec.ts`. See `.github/workflows/ci.yml` (PWTEST_SHARD_WEIGHTS).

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

  const enemies = page.getByRole("tab", { name: "Enemies" });
  const upgrades = page.getByRole("tab", { name: "Upgrades" });
  await expect(enemies).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(upgrades).toBeFocused();
  await expect(page.getByRole("tabpanel")).toHaveAttribute(
    "aria-labelledby",
    "almanac-tab-upgrades"
  );
  await page.keyboard.press("Home");
  await expect(enemies).toBeFocused();
  await expect(upgrades).toHaveAttribute("tabindex", "-1");
  await page.keyboard.press("End");
  await expect(upgrades).toBeFocused();

  await page.locator('[data-slot="card-title"] button').first().click();

  await expect(page.getByRole("button", { name: "Almanac" })).toBeVisible();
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
