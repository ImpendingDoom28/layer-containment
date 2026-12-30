import { readFileSync } from "node:fs";
import { onTestFinished, vi } from "vitest";
import type { LevelConfigData } from "../configs/levelConfig";
import { useGameStore } from "../stores/useGameStore";
import { useLevelStore } from "../stores/useLevelStore";
import { useSaveStore } from "../stores/useSaveStore";
import { useUpgradeGateStore } from "../stores/useUpgradeGateStore";
import { getGameplayEntityIds } from "../ecs/gameplayEntityIds";
import { createGameSession } from "../session/gameSession";
import type { GameSessionDependencies } from "../session/types";
import { makeWorld } from "./world";
import type {
  EnemyConfig,
  EnemyType,
  EnemyUpgradeConfig,
  EnemyUpgradeId,
  Tower,
  TowerConfig,
} from "../types/game";
export const basicEnemy: EnemyConfig = {
  id: "basic",
  name: "Basic",
  health: 10,
  speed: 1,
  reward: 2,
  color: "#fff",
  size: 0.4,
  healthLoss: 1,
  description: "",
};

const basicTower: TowerConfig = {
  id: "basic",
  name: "Basic",
  cost: 10,
  damage: 10,
  range: 2,
  fireRate: 1,
  targeting: "nearest",
  projectileType: "single",
  projectileSpeed: 5,
  color: "#fff",
  description: "",
  model: { url: "assets/models/tower_basic.glb", node: "Tower_Basic_ROOT" },
  muzzle: {
    turretNode: "Azimuth",
    barrelNode: "Elevation",
    muzzle: { x: 0, y: 0.3731, z: 1.071 },
  },
};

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

// `startRun` loads the difficulty config; the test serves the real file.
export const rawDifficultyConfig = readFileSync(
  "public/configs/difficulty.json",
  "utf-8"
);

// Session tests touch the real UI adapters. Run them serially within a file.
export const makeSession = (
  loadLevel: GameSessionDependencies["loadLevel"] = async () => makeLevel()
) => {
  const world = makeWorld();
  const game = useGameStore.getState(),
    level = useLevelStore.getState(),
    save = useSaveStore.getState(),
    gate = useUpgradeGateStore.getState();
  vi.stubGlobal("fetch", async (url: string): Promise<Response> => {
    if (String(url) === "/configs/difficulty.json") {
      return {
        ok: true,
        statusText: "OK",
        json: async () => JSON.parse(rawDifficultyConfig),
      } as Response;
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });

  useGameStore.setState({
    gameStatus: "menu",
    isGameConfigLoaded: true,
    isPageVisible: true,
    tileSize: 1,
    pathWidth: 1,
    towerHeight: 1,
    enemyTypes: { basic: structuredClone(basicEnemy) } as Record<
      EnemyType,
      EnemyConfig
    >,
    towerTypes: { basic: structuredClone(basicTower) } as Record<
      Tower["type"],
      TowerConfig
    >,
    enemyUpgrades: {} as Record<EnemyUpgradeId, EnemyUpgradeConfig>,
  });
  const session = createGameSession({ world, loadLevel });
  onTestFinished(() => {
    session.dispose();
    useGameStore.setState(game, true);
    useLevelStore.setState(level, true);
    useUpgradeGateStore.setState(gate, true);
    useSaveStore.setState(save, true);
    vi.unstubAllGlobals();
  });
  return { world, session, towerIds: getGameplayEntityIds(world).tower };
};
