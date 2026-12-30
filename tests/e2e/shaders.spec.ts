import { onOpenGame } from "./fixtures/navigation";
import { test } from "./test";

test("does not log WebGL shader compile failures when entering gameplay", async ({
  page,
}) => {
  // The shared page fixture fails on shader errors logged during startup.
  await onOpenGame(page, { waitForTowerShop: true });
});
