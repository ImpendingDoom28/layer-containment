import { MONEY_AFTER_FIRST_BASIC_TOWER, onPlaceBasicTower } from "./fixtures/towerPlacement";
import { onOpenGame } from "./fixtures/navigation";
import { expect, test } from "./test";

// Heavy WebGL flow; headroom for slow parallel workers.
test.setTimeout(90_000);

test("a short camera nudge over a tile does not place the selected tower", async ({
  page,
}) => {
  await onOpenGame(page, { waitForTowerShop: true });

  // A 4px nudge is past R3F's 2px click threshold but stays on the tile, so
  // the guard swallows the trailing click.
  await page.getByRole("button", { name: /Basic Tower/i }).click();

  const canvas = page.getByTestId("game-canvas");
  await canvas.hover({ position: { x: 720, y: 260 } });
  await page.mouse.down();
  await page.mouse.move(724, 260, { steps: 2 });
  await page.mouse.up();

  // Money is unchanged and placement mode stays active.
  await expect(
    page.getByRole("heading", { name: "150" })
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Cancel Selection" })
  ).toBeVisible();
});

test("places a basic tower and starts the first wave", async ({ page }) => {
  await onOpenGame(page, { waitForTowerShop: true });

  // Record the flash transition with an observer attached before placement.
  await page.evaluate(() => {
    const el = document.querySelector(
      '[data-testid="money-card-flash"]'
    ) as (HTMLDivElement & { __flashLog?: string[] }) | null;
    if (!el) {
      throw new Error("money card flash overlay is missing");
    }
    el.__flashLog = [];
    const record = () =>
      el.__flashLog?.push(`${el.className}|${el.dataset.moneyFlash ?? ""}`);
    new MutationObserver(record).observe(el, {
      attributes: true,
      attributeFilter: ["class", "data-money-flash"],
    });
  });

  await onPlaceBasicTower(page, MONEY_AFTER_FIRST_BASIC_TOWER);

  await expect(
    page.getByRole("heading", { name: String(MONEY_AFTER_FIRST_BASIC_TOWER) })
  ).toBeVisible();
  // Sticky placement selection.
  await expect(
    page.getByRole("button", { name: "Cancel Selection" })
  ).toBeVisible();

  await expect(
    page.getByTestId("money-card-flash")
  ).not.toHaveClass(/is-flashing/);

  const flashLog = await page.evaluate(() => {
    const el = document.querySelector(
      '[data-testid="money-card-flash"]'
    ) as HTMLDivElement & { __flashLog?: string[] };
    return el.__flashLog ?? [];
  });
  expect(
    flashLog.some(
      (entry) => entry.includes("is-flashing") && entry.endsWith("|decrease")
    )
  ).toBe(true);
  expect(flashLog.at(-1)).not.toContain("is-flashing");

  await page.getByRole("button", { name: "Start next wave" }).click();

  await expect(page.getByText("Not Started")).toBeHidden();
  await expect(page.getByText("1 / 7")).toBeVisible();
});
