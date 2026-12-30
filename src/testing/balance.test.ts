import { expect, it } from "vitest";

import {
  PLAYABLE_LEVEL_IDS,
  type PlayableLevelId,
} from "../game/configs/playableLevels";
import { DIFFICULTY_IDS, type DifficultyId } from "../game/configs/difficultyConfig";
import { playScenario } from "./balance";

// A loss is a lower bound for this policy. Improved play can exceed it.
const progress: Record<
  PlayableLevelId,
  Record<DifficultyId, number | "won">
> = {
  level_1: { easy: "won", normal: "won", hard: "won" },
  level_2: { easy: "won", normal: "won", hard: 5 },
  level_3: { easy: "won", normal: "won", hard: 8 },
  level_4: { easy: "won", normal: 5, hard: 4 },
  level_5: { easy: "won", normal: 8, hard: 8 },
  level_6: { easy: "won", normal: 4, hard: 4 },
};

for (const level of PLAYABLE_LEVEL_IDS) {
  for (const difficulty of DIFFICULTY_IDS) {
    it(
      level + " " + difficulty + " maintains seeded progression",
      async () => {
        const result = await playScenario(level, difficulty);
        const context = JSON.stringify(result);
        const expected = progress[level][difficulty];
        if (expected === "won") expect(result.status, context).toBe("won");
        else expect(result.wave, context).toBeGreaterThanOrEqual(expected);
        expect(result.kills, context).toBeGreaterThan(0);
        expect(result.placed, context).toBeGreaterThan(0);
        expect(result.waves, context).toHaveLength(result.wave);
      },
      60000
    );
  }
}
it("an undefended sector loses through leaks without inventing revenue", async () => {
  expect(await playScenario("level_1", "normal", false)).toMatchObject({
    status: "gameOver",
    kills: 0,
    balance: 150,
    health: 0,
    placed: 0,
  });
});
