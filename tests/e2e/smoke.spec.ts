import { onOpenMainMenu, onWaitForMainMenuReady } from "./fixtures/navigation";
import { expect, test } from "./test";

// Main-menu / navigation smoke tests, split out of the original `smoke.spec.ts`
// so no single spec file dominates a CI shard — Playwright shards by whole
// spec files, so an oversized file cannot be balanced. The in-game HUD tests
// live in `smokeIngame.spec.ts` and the two heaviest gameplay tests in
// `smokeGameplay.spec.ts`. See `.github/workflows/ci.yml` (PWTEST_SHARD_WEIGHTS).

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

test("opens Settings from the main menu and closes", async ({ page }) => {
  await onOpenMainMenu(page);

  await page.getByRole("button", { name: "Settings" }).click();

  await expect(page.getByText("Audio")).toBeVisible();
  await expect(page.getByText("General")).toBeVisible();
  await expect(page.getByText("Pause when tab is hidden")).toBeVisible();

  await page.locator('[data-slot="card-title"] button').first().click();

  await expect(page.getByRole("button", { name: "Play" })).toBeVisible();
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