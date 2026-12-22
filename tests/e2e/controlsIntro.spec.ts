import {
  CONTROLS_INTRO_SEEN_KEY,
  onOpenGame,
  onOpenGameOnFirstRun,
} from "./fixtures/navigation";
import { expect, test } from "./test";

// Target the text rather than the heading role (the Radix title would match both).
const introTitle = (page: import("@playwright/test").Page) =>
  page.getByText("How to play", { exact: true });

const expectIntroVisible = (page: import("@playwright/test").Page) =>
  expect(introTitle(page)).toBeVisible({ timeout: 20_000 });

test("shows the controls intro modal on the first run and remembers it", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await onOpenGameOnFirstRun(page);

  await expectIntroVisible(page);
  await expect(
    page.getByText('You can watch controls later in "Settings" / "Controls".')
  ).toBeVisible();

  await expect(
    page.getByRole("dialog").getByText("W", { exact: true })
  ).toBeVisible();
  await expect(
    page.getByRole("dialog").getByText("Space", { exact: true })
  ).toBeVisible();

  await page.getByRole("button", { name: "Got it" }).click();
  await expect(introTitle(page)).toBeHidden();

  const seen = await page.evaluate(
    (key) => localStorage.getItem(key),
    CONTROLS_INTRO_SEEN_KEY
  );
  expect(seen).toBe("1");
});

test("keeps the controls intro open until the player explicitly closes it", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await onOpenGameOnFirstRun(page);

  await expectIntroVisible(page);

  // Clicking the backdrop must not dismiss the intro.
  await page.mouse.click(5, 5);
  await expect(introTitle(page)).toBeVisible();

  await page.getByRole("button", { name: "Got it" }).click();
  await expect(introTitle(page)).toBeHidden();
});

test("does not show the controls intro to a returning player", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await onOpenGame(page, { waitForTowerShop: true });

  // The run is confirmed active before asserting the absence of the modal.
  await expect(
    page.getByRole("button", { name: "Start next wave" })
  ).toBeVisible();
  await expect(introTitle(page)).not.toBeVisible();
});
