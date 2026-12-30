import type { LevelConfigData } from "../game/configs/levelConfig";

export const makeLevel = (
  startingHealth = 37,
  startingMoney = 100,
  towers: LevelConfigData["towers"] = []
): LevelConfigData => ({
  name: "Test",
  label: "Test",
  description: "",
  startingHealth,
  startingMoney,
  gridSize: 8,
  waters: [],
  canyons: [],
  pathWaypoints: [
    [
      { x: 0, y: 0, z: 0 },
      { x: 2, y: 0, z: 0 },
    ],
  ],
  waveConfigs: [
    {
      spawnCap: 1,
      enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
    },
  ],
  buildings: [],
  towers,
  enemies: [],
  projectiles: [],
  quests: [],
  enemyWeights: null,
});
