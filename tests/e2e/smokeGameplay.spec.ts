import { onOpenGame } from "./fixtures/navigation";
import { onPlaceMultipleBasicTowers } from "./fixtures/towerPlacement";
import { expect, test } from "./test";

// Gameplay-flow smoke tests, split out of `smoke.spec.ts` so the two heaviest
// tests (each runs a full wave, ~200 s) form their own shard-friendly file —
// Playwright shards by whole spec files, so one oversized file cannot be
// balanced. See `.github/workflows/ci.yml` (PWTEST_SHARD_WEIGHTS).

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