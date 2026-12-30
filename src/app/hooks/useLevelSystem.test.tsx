import ReactThreeTestRenderer from "@react-three/test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { WorldProvider } from "koota/react";

import { testWorld, world } from "../../game/ecs/world";
import { statsActions } from "../../game/ecs/actions/statsActions";
import { runActions } from "../../game/ecs/actions/runActions";
import { runMoneyActions } from "../../game/ecs/actions/moneyActions";
import { runMoneySystem } from "../../game/ecs/systems/moneySystem";
import { runEventSink } from "../../game/ecs/systems/eventSinkSystem";
import { publishGameConfigToWorld } from "../../game/ecs/publishGameConfig";
import { levelActions } from "../../game/ecs/actions/levelActions";
import { towerActions } from "../../game/ecs/actions/towerActions";
import { getTowersFromWorld } from "../../game/ecs/selectors/towerSnapshots";
import { moneySpentRequest } from "../../game/ecs/traits/stats";
import { IsRun } from "../../game/ecs/traits/gameRun";
import { Money, moneyChangedRequest } from "../../game/ecs/traits/money";
import { useGameStore } from "../stores/useGameStore";
import { useLevelStore } from "../stores/useLevelStore";
import type { TowerConfig, TowerType } from "../../game/types/game";
import { gameEvents } from "../../shared/eventEmitter";
import { GameEvent } from "../../game/types/enums/events";
import { tileToWorldCoordinate } from "../../game/level/grid";
import { getPlanetRadius } from "../../game/level/planetSurfaceMapping";
import type { LevelSystem } from "./useLevelSystem";
import { useLevelSystem } from "./useLevelSystem";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const makeTowerConfig = (id: TowerType, cost: number): TowerConfig => ({
  id,
  name: id,
  cost,
  damage: 1,
  range: 2,
  fireRate: 1,
  targeting: "nearest",
  projectileType: "single",
  projectileSpeed: 5,
  color: "#fff",
  description: "",
  model: { url: "assets/models/tower_basic.glb", node: "Tower_Basic_ROOT" },
  muzzle: { turretNode: "Azimuth", muzzle: { x: 0, y: 0.3731, z: 1.071 } },
});

// A fixture tower that must block placement lives on `testWorld`.
const spawnTowerOnGameWorld = (id: number, gridX: number, gridZ: number) => {
  towerActions(testWorld).spawnTower(
    id,
    "basic",
    gridX,
    gridZ,
    gridX,
    gridZ,
    false
  );
};

let system: LevelSystem;

const Probe = () => {
  system = useLevelSystem();
  return null;
};

const deniedSpy = vi.fn();

// Spawn a run per test; `startRunMoney` stamps the default 100-grant.
const seedRun = (balance = 100): void => {
  runActions(testWorld).startRun();
  runMoneyActions(testWorld).startRunMoney(balance);
};

// Fold pending money receipts before the assertion reads the balance.
const foldMoney = (): void => {
  runMoneySystem(testWorld);
};

// A placement raises a receipt instead of emitting directly, so run the sink
// once to model the frame boundary.
const drainEvents = (): void => {
  runEventSink(testWorld);
};

beforeEach(() => {
  deniedSpy.mockClear();
  towerActions(testWorld).clearAllTowers();
  // Drain unfolded money receipts or the previous test's spend poisons the
  // next one's affordability check.
  for (const receipt of testWorld.query(moneyChangedRequest)) {
    receipt.destroy();
  }
  useLevelStore.getState().resetLevelState(world);
  seedRun(100);
  levelActions(testWorld).spawnLevelEntity({
    run: 1,
    gridSize: 8,
    radius: getPlanetRadius(8, 1),
    gridOffset: 0,
    tileSize: 1,
    pathWaypoints: [],
    totalWaves: 0,
    waveConfigs: [],
    boss: null,
    buildings: [],
    enemyWeights: null,
    waters: [],
    canyons: [],
    blockage: null,
    projectiles: [],
    quests: [],
  });
  useGameStore.setState({
    towerTypes: {
      basic: makeTowerConfig("basic", 10),
    } as Record<TowerType, TowerConfig>,
    tileSize: 1,
    pathWidth: 1,
    towerHeight: 1,
  });
  publishGameConfigToWorld(testWorld, {
    towerTypes: {
      basic: makeTowerConfig("basic", 10),
    } as Record<TowerType, TowerConfig>,
    enemyTypes: null,
    enemyUpgrades: null,
    tileSize: 1,
    towerSellPriceMultiplier: 1,
    towerHeight: 1,
    fullRefund: true,
  });

  gameEvents.on(GameEvent.UI_ACTION_DENIED, (data) => deniedSpy(data));
});

const renderSystem = async () => {
  const renderer = await ReactThreeTestRenderer.create(
    <WorldProvider world={testWorld}>
      <Probe />
    </WorldProvider>
  );
  return renderer;
};

describe("useLevelSystem.placeTower denial feedback", () => {
  it("emits blocked_tile when placing on an occupied tile", async () => {
    spawnTowerOnGameWorld(1, 3, 3);

    const renderer = await renderSystem();
    try {
      const ok = system.placeTower(3, 3, "basic");

      drainEvents();
      expect(ok).toBe(false);
      expect(deniedSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          reason: "blocked_tile",
          towerType: "basic",
          elementId: "tower-shop-row-basic",
        })
      );
    } finally {
      renderer.unmount();
    }
  });

  it("carries the blocked tile's world position for the ripple", async () => {
    spawnTowerOnGameWorld(1, 3, 3);

    const renderer = await renderSystem();
    try {
      const ok = system.placeTower(3, 3, "basic");

      drainEvents();
      expect(ok).toBe(false);
      expect(deniedSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          reason: "blocked_tile",
          worldPosition: {
            x: tileToWorldCoordinate(3, 8, 1),
            z: tileToWorldCoordinate(3, 8, 1),
          },
        })
      );
    } finally {
      renderer.unmount();
    }
  });

  it("emits insufficient_funds when the tower is unaffordable", async () => {
    seedRun(0);

    const renderer = await renderSystem();
    try {
      const ok = system.placeTower(0, 0, "basic");

      drainEvents();
      expect(ok).toBe(false);
      expect(deniedSpy).toHaveBeenCalledWith({
        reason: "insufficient_funds",
        towerType: "basic",
        elementId: "tower-shop-row-basic",
      });
      // The ripple only plays for blocked tiles.
      expect(deniedSpy.mock.calls[0]?.[0]?.worldPosition).toBeUndefined();
    } finally {
      renderer.unmount();
    }
  });

  it("fails silently when the tower type is unknown (not a player action)", async () => {
    const renderer = await renderSystem();
    try {
      const ok = system.placeTower(0, 0, "laser");

      drainEvents();
      expect(ok).toBe(false);
      expect(deniedSpy).not.toHaveBeenCalled();
    } finally {
      renderer.unmount();
    }
  });

  it("places the tower and emits no denial on a free tile", async () => {
    seedRun(100);

    const renderer = await renderSystem();
    try {
      const ok = system.placeTower(1, 1, "basic");

      drainEvents();
      expect(ok).toBe(true);
      expect(deniedSpy).not.toHaveBeenCalled();
      expect(getTowersFromWorld(testWorld)).toHaveLength(1);
      foldMoney();
      expect(testWorld.queryFirst(IsRun)?.get(Money)?.balance).toBe(90);
    } finally {
      renderer.unmount();
    }
  });

  it("raises a moneySpentRequest when a run is active", async () => {
    seedRun(100);
    statsActions(testWorld).startRunStats();

    const renderer = await renderSystem();
    try {
      const ok = system.placeTower(1, 1, "basic");

      expect(ok).toBe(true);
      const receipt = testWorld.queryFirst(moneySpentRequest);
      expect(receipt?.get(moneySpentRequest)).toEqual({
        towerType: "basic",
        amount: 10,
      });
    } finally {
      renderer.unmount();
      statsActions(testWorld).endRunStats();
    }
  });

  it("raises no moneySpentRequest when no run is active (menu)", async () => {
    const renderer = await renderSystem();
    try {
      const ok = system.placeTower(1, 1, "basic");

      expect(ok).toBe(true);
      expect(testWorld.queryFirst(moneySpentRequest)).toBeUndefined();
    } finally {
      renderer.unmount();
    }
  });

  it("prefers insufficient_funds over blocked_tile", async () => {
    seedRun(0);
    spawnTowerOnGameWorld(1, 2, 2);

    const renderer = await renderSystem();
    try {
      const ok = system.placeTower(2, 2, "basic");

      drainEvents();
      expect(ok).toBe(false);
      expect(deniedSpy).toHaveBeenCalledWith({
        reason: "insufficient_funds",
        towerType: "basic",
        elementId: "tower-shop-row-basic",
      });
    } finally {
      renderer.unmount();
    }
  });
});

describe("useLevelSystem.placeTower selection after purchase", () => {
  it("deselects the pending tower type when the purchase drains the balance", async () => {
    // Exactly one tower's cost left: the pending selection must drop.
    seedRun(10);
    useGameStore.setState({ selectedTowerTypeToPlace: "basic" });

    const renderer = await renderSystem();
    try {
      const ok = system.placeTower(1, 1, "basic");

      foldMoney();
      expect(ok).toBe(true);
      expect(useGameStore.getState().selectedTowerTypeToPlace).toBeNull();
    } finally {
      renderer.unmount();
    }
  });

  it("keeps the pending selection when the player can still afford another", async () => {
    seedRun(100);
    useGameStore.setState({ selectedTowerTypeToPlace: "basic" });

    const renderer = await renderSystem();
    try {
      const ok = system.placeTower(1, 1, "basic");

      foldMoney();
      expect(ok).toBe(true);
      expect(useGameStore.getState().selectedTowerTypeToPlace).toBe("basic");
    } finally {
      renderer.unmount();
    }
  });

  it("leaves a pending selection of another type untouched when it drains the balance", async () => {
    // The deselect only targets the placed type, so the pending "laser" stays.
    seedRun(15);
    useGameStore.setState({
      towerTypes: {
        basic: makeTowerConfig("basic", 10),
        laser: makeTowerConfig("laser", 5),
      } as Record<TowerType, TowerConfig>,
      selectedTowerTypeToPlace: "laser",
    });
    publishGameConfigToWorld(testWorld, {
      towerTypes: {
        basic: makeTowerConfig("basic", 10),
        laser: makeTowerConfig("laser", 5),
      } as Record<TowerType, TowerConfig>,
      enemyTypes: null,
      enemyUpgrades: null,
      tileSize: 1,
      towerSellPriceMultiplier: 1,
      towerHeight: 1,
      fullRefund: true,
    });

    const renderer = await renderSystem();
    try {
      const ok = system.placeTower(1, 1, "basic");

      foldMoney();
      expect(ok).toBe(true);
      expect(useGameStore.getState().selectedTowerTypeToPlace).toBe("laser");
    } finally {
      renderer.unmount();
    }
  });
});
