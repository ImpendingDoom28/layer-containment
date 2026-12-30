import { type Locator, type Page } from "@playwright/test";

import { watchBrowserErrors } from "./fixtures/browserErrors";
import { onOpenGame, onOpenMainMenu } from "./fixtures/navigation";
import { expect, standDownUpdateCheck, test } from "./test";

// Mobile layout checks at a phone portrait viewport. The fixture's
// `waitForTowerShop` waits for a desktop-only heading, so these tests wait
// for the `tower-shop` testid instead.
const MOBILE_VIEWPORT = { width: 375, height: 667 };

test.use({ viewport: MOBILE_VIEWPORT });

type Box = { x: number; y: number; width: number; height: number };

// Waiting for opacity to reach 1 guarantees the shared 1s transition has
// finished; compositor-driven and immune to SwiftShader dropped frames.
const waitForMenuSettled = async (page: Page) => {
  const panel = page.locator("div.transition-all.duration-1000.ease-out");
  await expect
    .poll(
      () => panel.evaluate((el) => getComputedStyle(el).opacity),
      { timeout: 15_000, message: "main menu panel did not finish fading in" }
    )
    .toBe("1");
};

// Wait for the position to stop moving (the panel animates in over 1s).
const expectSettledBox = async (
  page: Page,
  locator: Locator,
  name: string
): Promise<Box> => {
  let previous: Box | null = null;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const box = await locator.boundingBox();
    if (box) {
      if (previous && box.x === previous.x && box.y === previous.y) {
        return box;
      }
      previous = box;
    }
    await page.waitForTimeout(100);
  }
  throw new Error(`${name} did not settle within the timeout`);
};

const openGameOnMobile = async (page: Page) => {
  await onOpenGame(page);
  await expect(page.getByTestId("tower-shop")).toBeVisible({ timeout: 20_000 });
};

test("main menu fits the mobile viewport", async ({ page }) => {
  await onOpenMainMenu(page);
  await waitForMenuSettled(page);

  const play = page.getByRole("button", { name: "Play" });
  await expect(play).toBeVisible();
  const playBox = await expectSettledBox(page, play, "Play button");
  expect(playBox.x).toBeGreaterThanOrEqual(0);
  expect(playBox.x + playBox.width).toBeLessThanOrEqual(MOBILE_VIEWPORT.width);

  const title = page.getByRole("heading", { level: 1 }).first();
  await expect(title).toBeVisible();
  const titleBox = await expectSettledBox(page, title, "title");
  expect(titleBox.x + titleBox.width).toBeLessThanOrEqual(MOBILE_VIEWPORT.width);

  const creator = page.getByRole("button", { name: "Level Creator" });
  await expect(creator).toBeVisible();
  const creatorBox = await expectSettledBox(page, creator, "Level Creator button");
  expect(creatorBox.x + creatorBox.width).toBeLessThanOrEqual(
    MOBILE_VIEWPORT.width
  );
});

test("in-game HUD uses a bottom shop bar and a top stats strip", async ({
  page,
}) => {
  await openGameOnMobile(page);

  const shop = page.getByTestId("tower-shop");
  const shopBox = await expectSettledBox(page, shop, "tower shop bar");
  // The shop is a wide bottom bar, not a 320px left column.
  expect(shopBox.width).toBeGreaterThanOrEqual(320);
  expect(shopBox.y).toBeGreaterThan(MOBILE_VIEWPORT.height * 0.7);
  expect(shopBox.y + shopBox.height).toBeLessThanOrEqual(
    MOBILE_VIEWPORT.height
  );

  const stats = page.getByTestId("game-stats");
  const statsBox = await expectSettledBox(page, stats, "stats strip");
  expect(statsBox.y).toBeLessThanOrEqual(48);
  expect(statsBox.x + statsBox.width).toBeLessThanOrEqual(
    MOBILE_VIEWPORT.width
  );

  await expect(page.getByTestId("wave-count")).toBeVisible();
  await expect(page.getByText("Wave:")).toBeVisible();

  // The mobile menu button lives inside the header strip.
  const menuButton = page.getByTestId("mobile-menu-button");
  await expect(menuButton).toBeVisible();
  const header = page.getByTestId("game-stats-header");
  const headerBox = await expectSettledBox(page, header, "stats header");
  const menuBox = await menuButton.boundingBox();
  expect(menuBox).not.toBeNull();
  expect(menuBox!.y).toBeGreaterThanOrEqual(headerBox.y);
  expect(menuBox!.y + menuBox!.height).toBeLessThanOrEqual(
    headerBox.y + headerBox.height
  );
});

test("a tower can be selected and deselected from the bottom shop bar", async ({
  page,
}) => {
  // Placement cannot be exercised here; the selection flow can.
  await openGameOnMobile(page);

  // The tower name is an aria-label, so select by testid. The selected row is
  // the only selection indicator now (there is no cancel button): a selected
  // tower renders the "default" button variant, unselected ones "outline".
  // Clicking the selected row again toggles the selection off.
  const basic = page.getByTestId("tower-basic");
  await expect(basic).toBeVisible();
  await basic.click();
  await expect(basic).toHaveAttribute("data-variant", "default");

  await basic.click();
  await expect(basic).not.toHaveAttribute("data-variant", "default");
});

test("game menu opens from the mobile menu button", async ({ page }) => {
  await openGameOnMobile(page);

  await page.getByTestId("mobile-menu-button").click();
  await expect(page.getByRole("heading", { name: "Game Menu" })).toBeVisible();

  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Game Menu" })).toBeHidden();
});

// Without the landscape-touch exception in `useIsMobile` the game would fall
// back to the desktop side-panel layout.
test("landscape touch phone keeps the mobile HUD layout", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    viewport: { width: 812, height: 375 },
    hasTouch: true,
  });
  const page = await context.newPage();
  const stopWatching = watchBrowserErrors(page);
  try {
    // This page bypasses the shared fixture.
    await standDownUpdateCheck(page, baseURL);
    await onOpenGame(page);

    const shop = page.getByTestId("tower-shop");
    const shopBox = await expectSettledBox(page, shop, "tower shop bar");
    expect(shopBox.width).toBeGreaterThanOrEqual(320);
    expect(shopBox.y).toBeGreaterThan(375 * 0.7);
    expect(shopBox.y + shopBox.height).toBeLessThanOrEqual(375);

    const statsBox = await expectSettledBox(
      page,
      page.getByTestId("game-stats"),
      "stats strip"
    );
    expect(statsBox.y).toBeLessThanOrEqual(48);
    expect(statsBox.x + statsBox.width).toBeLessThanOrEqual(812);

    await expect(page.getByTestId("mobile-menu-button")).toBeVisible();
  } finally {
    const errors = stopWatching();
    await context.close();
    expect(errors, "Unexpected browser errors during the test").toEqual([]);
  }
});
