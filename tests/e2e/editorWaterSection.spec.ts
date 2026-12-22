import { expect, test } from "./test";

import { onOpenEditor } from "./fixtures/navigation";

// The accordion is controlled: it (re)opens the active mode's section on mode
// change, while a user-closed section stays closed until the mode changes.
test("opens the water section when water mode starts and honors closed sections", async ({
  page,
}) => {
  await onOpenEditor(page);

  // Fresh editor: water mode is off.
  await expect(page.getByText("Water footprint")).not.toBeVisible();

  const waterRail = page.locator('button[title="Water"]');
  const inspector = page.locator("div.max-w-xl");
  const waterTrigger = inspector.getByRole("button", { name: "Water" });

  // 1. Entering water mode opens the section.
  await waterRail.click();
  await expect(waterTrigger).toBeVisible();
  await expect(page.getByText("Water footprint")).toBeVisible();

  // 2. Stays closed while in water mode.
  await waterTrigger.click();
  await expect(page.getByText("Water footprint")).not.toBeVisible();
  await expect(waterTrigger).toBeVisible();

  // 3. Leaving removes it; returning reopens it.
  await page.locator('button[title="Select"]').click();
  await expect(waterTrigger).not.toBeVisible();
  await waterRail.click();
  await expect(page.getByText("Water footprint")).toBeVisible();

  // 4. Unmodified R rotates: north half becomes east half.
  await page.getByRole("button", { name: "North half" }).click();
  const northBefore = await page
    .getByRole("button", { name: "North half" })
    .getAttribute("aria-pressed");
  const eastBefore = await page
    .getByRole("button", { name: "East half" })
    .getAttribute("aria-pressed");
  await page.keyboard.press("r");
  const northAfter = await page
    .getByRole("button", { name: "North half" })
    .getAttribute("aria-pressed");
  const eastAfter = await page
    .getByRole("button", { name: "East half" })
    .getAttribute("aria-pressed");
  expect(northBefore).toBe("true");
  expect(eastBefore).toBe("false");
  expect(northAfter).toBe("false");
  expect(eastAfter).toBe("true");

  await waterTrigger.click();
  await expect(page.getByText("Water footprint")).not.toBeVisible();

  // 5. A selected path must not block the section.
  await page.getByRole("button", { name: "Path" }).click();
  await page.locator('button[title="Water"]').click();
  await expect(page.getByText("Water footprint")).toBeVisible();
});
