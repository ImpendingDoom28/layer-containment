import { expect, test } from "@playwright/test";

for (const name of ["upgrades", "impact"]) {
  test(`renders ${name} at a fixed animation phase`, async ({ page }) => {
    await page.goto("/tests/visual/fixture.html?" + name);
    await expect(page.locator("body")).toHaveAttribute("data-ready", "true");
    await expect(page.locator("canvas")).toHaveScreenshot(name + ".png");
  });
}
