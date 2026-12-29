import { onOpenGame } from "./fixtures/navigation";
import { expect, test } from "./test";

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`camera feedback survives comet and unaffordable tower at different zooms (${reducedMotion})`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await page.emulateMedia({ reducedMotion });
    await onOpenGame(page, { waitForTowerShop: true });
    // The button appears only after the opening comet and portal rise settle.
    await expect(
      page.getByRole("button", { name: "Start next wave" })
    ).toBeVisible();
    const chain = page.getByRole("button", { name: /Chain Lightning/i });
    for (const wheel of [-500, 1000]) {
      await page.mouse.move(640, 360);
      await page.mouse.wheel(0, wheel);
      // The app deliberately handles presses on aria-disabled shop cards.
      await chain.click({ force: true });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
          })
      );
      await expect(
        page.getByRole("heading", { name: "Tower Shop" })
      ).toBeVisible();
      await expect
        .poll(() =>
          page.evaluate(() => {
            const bridge = (
              window as unknown as {
                __gameCamera?: {
                  camera: { position: { x: number; y: number; z: number } };
                };
              }
            ).__gameCamera;
            return bridge
              ? [
                  bridge.camera.position.x,
                  bridge.camera.position.y,
                  bridge.camera.position.z,
                ].every(Number.isFinite)
              : false;
          })
        )
        .toBe(true);
    }
    expect(errors).toEqual([]);
  });
}
