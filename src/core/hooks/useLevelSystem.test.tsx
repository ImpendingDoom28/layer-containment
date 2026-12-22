import ReactThreeTestRenderer from "@react-three/test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { WorldProvider } from "koota/react";

import { testWorld, world } from "../ecs/world";
import { statsActions } from "../ecs/actions/statsActions";
import { runActions } from "../ecs/actions/runActions";
import { runMoneyActions } from "../ecs/actions/moneyActions";
import { runMoneySystem } from "../ecs/systems/moneySystem";
import { runEventSink } from "../ecs/systems/eventSinkSystem";
import { publishGameConfigToWorld } from "../ecs/publishGameConfig";
import { levelActions } from "../ecs/actions/levelActions";
import { towerActions } from "../ecs/actions/towerActions";
import { getTowersFromWorld } from "../ecs/selectors/towerSnapshots";
import { moneySpentRequest } from "../ecs/traits/stats";
import { IsRun } from "../ecs/traits/gameRun";
import { Money, moneyChangedRequest } from "../ecs/traits/money";
import { EntityIdProvider } from "../contexts/EntityIdContext";
import { useGameStore } from "../stores/useGameStore";
import { useLevelStore } from "../stores/useLevelStore";
import type { TowerConfig, TowerType } from "../types/game";
import { gameEvents } from "../../utils/eventEmitter";
import { GameEvent } from "../types/enums/events";
import { tileToWorldCoordinate } from "../../utils/levelEditor";
import { getPlanetRadius } from "../../utils/planetSurfaceMapping";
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

// Spawns a tower entity on `testWorld` — the placement check reads tower
// occupancy from the world the action runs on, so a fixture tower that must
// block placement lives there (the hook under test acts on `testWorld`).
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

// The run entity (with its money balance) is what the placement validation
// and the money fold read; spawn one per test so the hook's world has a run.
// `startRunMoney` also stamps the default 100-grant the old store fixture
// carried, so the tests that do not seed a run still see an affordable run.
const seedRun = (balance = 100): void => {
  runActions(testWorld).startRun();
  runMoneyActions(testWorld).startRunMoney(balance);
};

// Folds any pending money receipts so a placement's spend lands on the
// balance before the assertion reads it (the pipeline's fold step).
const foldMoney = (): void => {
  runMoneySystem(testWorld);
};

// Drains the event receipts a placement raised (the pipeline's sink step) so
// the denial reaches the bus the spy listens on. A placement raises the
// `uiActionDeniedReceipt` instead of emitting `UI_ACTION_DENIED` directly, so
// the test models the frame boundary by running the sink once.
const drainEvents = (): void => {
  runEventSink(testWorld);
};

beforeEach(() => {
  deniedSpy.mockClear();
  // Both worlds are module singletons: `testWorld`'s placed towers and
  // fixture towers leak across tests, so clear them every time.
  towerActions(testWorld).clearAllTowers();
  // Unfolded `moneyChangedRequest` receipts leak across tests too (a
  // placement raises one and only `runMoneySystem` folds it), and the
  // placement validation reads the *effective* balance — so drain them
  // before seeding, or the previous test's spend poisons the next one's
  // affordability check.
  for (const receipt of testWorld.query(moneyChangedRequest)) {
    receipt.destroy();
  }
  useLevelStore.getState().resetLevelState(world);
  // The placement validation reads the run's money balance from the world, so
  // every test starts with a run carrying the old store fixture's grant.
  seedRun(100);
  // The placement validation reads the level's statics (grid size, blockage)
  // from the world's `IsLevel` entity now, so the fixture spawns one on
  // `testWorld` (the hook under test acts on that world).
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
  // The simulation reads the tower catalog from the world, so the fixture
  // publishes it after the store change (the config is a parameter now).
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
      <EntityIdProvider>
        <Probe />
      </EntityIdProvider>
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
      // No on-field position for an unaffordable denial: the ripple only
      // plays for blocked tiles.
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
      // Cost was spent (100 - 10 = 90).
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
      // Clean up the run so it doesn't leak into other tests.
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
    // Exactly one tower's cost left: the placement succeeds, and the next
    // one would be unaffordable, so the pending selection must drop now.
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
    // The player has "laser" (cost 5) pending, but places a "basic" (cost 10)
    // that drains the balance to 5 — below the pending laser's cost. The
    // deselect only ever targets the placed type, so the pending "laser"
    // stays (the player can still place it with the 5 left).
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
