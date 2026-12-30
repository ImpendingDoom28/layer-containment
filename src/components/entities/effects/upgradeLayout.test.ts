import { expect, it } from "vitest";

import { buildEffectLayout } from "./upgradeLayout";

it("keeps independent tiers, colors and point counts for a mixed stack", () => {
  expect(
    buildEffectLayout(
      [
        { id: "regenerating", tier: 3 },
        { id: "swift", tier: 2 },
        { id: "armored", tier: 1 },
      ],
      null
    )
  ).toMatchObject({
    regenParticleCount: 8,
    swiftTier: 2,
    shieldTier: 1,
    shieldColor: "#ffffff",
    hasMissingOut: false,
  });
});
