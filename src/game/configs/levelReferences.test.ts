import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { levelConfigSchema } from "./levelConfig";
import { getLevelReferenceErrors } from "./levelReferences";

const level = () =>
  levelConfigSchema.parse(
    JSON.parse(readFileSync("public/configs/levels/level_2.json", "utf8"))
  );

describe("level references", () => {
  it("accepts shipped references", () => {
    expect(getLevelReferenceErrors(level())).toEqual([]);
  });

  it("reports missing wave and boss paths", () => {
    const data = level();
    data.waveConfigs[0].enemies[0].pathIndex = data.pathWaypoints.length;
    if (!data.boss) throw new Error("expected a boss in level 2");
    data.boss.pathSwap = [
      { atProgress: 0.5, targetPathIndex: data.pathWaypoints.length },
    ];
    expect(getLevelReferenceErrors(data)).toEqual([
      "waveConfigs.0.enemies.0.pathIndex references a missing path",
      "boss.pathSwap.0.targetPathIndex references a missing path",
    ]);
  });
});
