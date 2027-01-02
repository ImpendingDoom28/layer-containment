import { readFileSync } from "node:fs";

import { COMET_FLIGHT_DURATION_S } from "../game/constants/cometReveal";
import type { PlayableLevelId } from "../game/configs/playableLevels";
import { tileToWorldCoordinate } from "../game/level/grid";
import { getPathLength, getPositionAlongPath } from "../game/level/pathUtils";
import type { DifficultyId } from "../game/configs/difficultyConfig";
import { levelConfigSchema } from "../game/configs/levelConfig";
import { gameConfigSchema } from "../game/configs/gameConfig";
import type { EnemyUpgradeId, TowerType } from "../game/types/game";
import { createHeadlessRun } from "./headless";

const preference: EnemyUpgradeId[] = [
  "regenerating",
  "missingOut",
  "slowResistance",
  "reinforcements",
  "swift",
  "armored",
];
const plan: TowerType[] = [
  "basic",
  "basic",
  "basic",
  "slow",
  "laser",
  "basic",
  "laser",
  "brl",
];
const game = gameConfigSchema.parse(
  JSON.parse(readFileSync("public/configs/game.json", "utf8"))
);

// Greedily cover the most path samples, including shared segments once per lane.
// The actual placement action still decides terrain, occupancy and affordability.
const rankedTiles = (level: PlayableLevelId) => {
  const data = levelConfigSchema.parse(
    JSON.parse(readFileSync("public/configs/levels/" + level + ".json", "utf8"))
  );
  const paths = data.pathWaypoints.flatMap((path) => {
    const length = Math.ceil(getPathLength(path));
    return Array.from({ length }, (_, i) =>
      getPositionAlongPath(i / length, path)
    );
  });
  const tiles = Array.from({ length: data.gridSize ** 2 }, (_, i) => {
    const x = i % data.gridSize,
      z = Math.floor(i / data.gridSize);
    const coord = (n: number) =>
      tileToWorldCoordinate(n, data.gridSize, game.tileSize);
    const score = paths.filter(
      (p) =>
        Math.hypot(p.x - coord(x), p.z - coord(z)) <=
        game.towerTypes.basic!.range
    ).length;
    return { x, z, score };
  });
  return tiles.sort((a, b) => b.score - a.score);
};

export const playScenario = async (
  level: PlayableLevelId,
  difficulty: DifficultyId,
  defend = true
) => {
  const seed = 91;
  const stepSeconds = 1 / 15;
  // Keep seeded combat runs on the same simulation ticks when the cinematic
  // changes length. The first step still stamps the reveal's start time.
  const extraFlightTime = COMET_FLIGHT_DURATION_S - 1.2;
  const run = await createHeadlessRun({
    level,
    difficulty,
    seed,
    stepSeconds,
    viewTime: (time) => time > stepSeconds ? time + extraFlightTime : time,
  });
  const waves = [];
  let placed = 0;
  let cursor = 0;
  try {
    const tiles = rankedTiles(level);
    const initial = run.status();
    const check = (condition: boolean, reason: string) => {
      if (!condition)
        throw new Error(
          reason + " " + JSON.stringify({ ...run.status(), placed, defend })
        );
    };
    run.advanceUntil((s) => s.ready, 60);
    for (let wave = 1; wave <= initial.totalWaves; wave++) {
      while (defend && cursor < tiles.length) {
        // Cover the Warden after its final lane swap from the more distant tiles.
        const tower =
          level === "level_6" && placed >= 35
            ? "sniper"
            : plan[placed % plan.length];
        const cost = game.towerTypes[tower]!.cost;
        const before = run.status().balance;
        if (before < cost) break;
        const { x, z } = tiles[cursor++];
        const ok = run.command({ type: "place", tower, x, z });
        check(
          run.status().balance === before - (ok ? cost : 0),
          "Unexpected debit"
        );
        if (ok) placed++;
      }
      const before = run.status();
      check(run.command({ type: "wave" }), "Wave rejected");
      const end = run.advanceUntil(
        (s) => s.status !== "playing" || s.ready || !!s.choices.length,
        15 * 240
      );
      const { quests, stats } = run.snapshot();
      const spent = Object.values(stats.spendByTowerType).reduce(
        (a, b) => a + b,
        0
      );
      check(
        end.wave === wave && quests?.wavesStarted === wave,
        "Wave counter mismatch"
      );
      check(end.health >= 0 && end.health <= before.health, "Invalid health");
      check(
        end.balance >= 0 &&
          end.balance === initial.balance + stats.totalEarned - spent,
        "Balance mismatch"
      );
      waves.push({
        wave,
        health: end.health,
        balance: end.balance,
        kills: stats.totalKills,
        steps: end.steps,
      });
      if (end.status !== "playing") break;
      if (end.choices.length) {
        const upgrade = preference.find((id) => end.choices.includes(id))!;
        check(run.command({ type: "pick", upgrade }), "Upgrade rejected");
        run.advanceUntil((s) => s.ready, 3);
      }
    }
    const {
      status,
      health,
      stats,
      quests,
      balance,
      wave,
      seconds,
      totalWaves,
    } = run.snapshot();
    check(
      status === "won"
        ? wave === totalWaves && health > 0 && !!quests?.victory
        : status === "gameOver" && health === 0 && !!quests?.runOver,
      "Invalid outcome"
    );
    return {
      level,
      difficulty,
      seed,
      status,
      wave,
      totalWaves,
      health,
      balance,
      kills: stats.totalKills,
      placed,
      seconds: Math.round(seconds),
      waves,
    };
  } finally {
    run.dispose();
  }
};
