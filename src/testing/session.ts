import { readFileSync } from "node:fs";
import { onTestFinished, vi } from "vitest";

import { makeLevel } from "./level";
import { useGameStore } from "../app/stores/useGameStore";
import { useLevelStore } from "../app/stores/useLevelStore";
import { useSaveStore } from "../app/stores/useSaveStore";
import { getGameplayEntityIds } from "../game/ecs/gameplayEntityIds";
import { createAppSession } from "../app/appSession";
import type { GameSessionDependencies } from "../game/session/types";
import { makeWorld } from "./world";
import type {
  EnemyConfig,
  EnemyType,
  EnemyUpgradeConfig,
  EnemyUpgradeId,
  Tower,
  TowerConfig,
} from "../game/types/game";

const basicEnemy: EnemyConfig = {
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
    save = useSaveStore.getState();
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
  const session = createAppSession({ world, loadLevel });
  onTestFinished(() => {
    session.dispose();
    useGameStore.setState(game, true);
    useLevelStore.setState(level, true);
    useSaveStore.setState(save, true);
    vi.unstubAllGlobals();
  });
  return { world, session, towerIds: getGameplayEntityIds(world).tower };
};
