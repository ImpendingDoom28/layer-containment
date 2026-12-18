import { afterEach, describe, expect, it } from "vitest";

import { gameEvents } from "../../utils/eventEmitter";
import { GameEvent } from "../types/enums/events";
import type { LevelConfigData } from "../configs/levelConfig";
import { world } from "../ecs/world";
import { CometReveal, IsLevel, LevelBlockage } from "../ecs/traits/level";
import { LevelQuests } from "../ecs/traits/quest";
import { getTilePlacementState } from "../../utils/tilePlacement";
import { useGameStore } from "./useGameStore";
import { useLevelStore } from "./useLevelStore";

const state = () => useLevelStore.getState();

type LevelEnteredData = {
  run: number;
  portalPositions: { x: number; z: number }[];
};

// `initializeLevelState` only indexes the game-config records when the level
// has towers/enemies; the empty test level never does, so the stubs only need
// to be non-null for the early return to be skipped.
const seedGameConfig = () =>
  useGameStore.setState({
    tileSize: 1,
    towerTypes: {} as never,
    enemyTypes: {} as never,
    enemyUpgrades: {} as never,
  });

const levelData: LevelConfigData = {
  name: "test",
  label: "",
  description: "",
  startingMoney: 10,
  startingHealth: 1,
  gridSize: 4,
  // Two spawn portals; each portal's flat position is its first waypoint.
  pathWaypoints: [
    [
      { x: 1, y: 0, z: 2 },
      { x: 3, y: 0, z: 4 },
    ],
    [
      { x: 0, y: 0, z: 1 },
      { x: 2, y: 0, z: 3 },
    ],
  ],
  waveConfigs: [],
  waters: [],
  canyons: [],
  buildings: [],
  towers: [],
  enemies: [],
  projectiles: [],
  quests: [],
  enemyWeights: null,
};

describe("useLevelStore level load", () => {
  let unsubscribe: (() => void) | undefined;
  const received: LevelEnteredData[] = [];

  afterEach(() => {
    unsubscribe?.();
    unsubscribe = undefined;
    received.length = 0;
    useLevelStore.getState().resetLevelState(world);
    useGameStore.setState({
      tileSize: 0,
      towerTypes: null,
      enemyTypes: null,
      enemyUpgrades: null,
    });
  });

  const subscribe = () => {
    unsubscribe = gameEvents.on<LevelEnteredData>(
      GameEvent.LEVEL_ENTERED,
      (data) => {
        received.push(data);
      }
    );
  };

  it("emits LEVEL_ENTERED with the load id and each spawn portal's flat position", () => {
    seedGameConfig();
    subscribe();

    useLevelStore.getState().initializeLevelState(world, levelData, 1);

    expect(received.length).toBe(1);
    const { run, portalPositions } = received[0];
    expect(run).toBe(useLevelStore.getState().levelEnterRun);
    expect(run).toBeGreaterThan(0);
    // The first waypoint of each path, in flat (x, z) field coordinates.
    expect(portalPositions).toEqual([
      { x: 1, z: 2 },
      { x: 0, z: 1 },
    ]);
    // The store does not arm the reveal itself — the scene's CometStrike
    // orchestrator does, so a level loaded by a scene without a comet (the
    // testing level) is unaffected. The reveal now lives on the world's
    // `IsLevel` entity, so the store field is gone.
    expect(world.queryFirst(IsLevel)?.get(CometReveal)).toBe(null);
  });

  it("bumps the load id per load and keeps it monotonic across resetLevelState", () => {
    seedGameConfig();
    subscribe();

    const baseline = useLevelStore.getState().levelEnterRun;
    useLevelStore.getState().initializeLevelState(world, levelData, 1);
    const runA = useLevelStore.getState().levelEnterRun;
    expect(runA).toBe(baseline + 1);

    // A reset preserves the monotonic id (so a restart gets a fresh id) and
    // tears down the level entity (with its reveal).
    useLevelStore.getState().resetLevelState(world);
    expect(useLevelStore.getState().levelEnterRun).toBe(runA);
    expect(world.queryFirst(IsLevel)).toBeUndefined();

    // The next load gets a strictly higher id, so a restart replays the
    // comet reveal even on the same level.
    useLevelStore.getState().initializeLevelState(world, levelData, 1);
    const runB = useLevelStore.getState().levelEnterRun;
    expect(runB).toBe(runA + 1);
    expect(runB).toBeGreaterThan(runA);
    expect(received[1]?.run).toBe(runB);
  });

  it("omits a path with no waypoints from the portal positions (no throw)", () => {
    seedGameConfig();
    subscribe();
    // The level-config schema permits an empty inner array; such a path has no
    // spawn portal, so it must be skipped rather than indexed at `[0]`.
    const emptyPathLevel: LevelConfigData = {
      ...levelData,
      pathWaypoints: [[{ x: 1, y: 0, z: 2 }], []],
    };

    expect(() =>
      useLevelStore.getState().initializeLevelState(world, emptyPathLevel, 1)
    ).not.toThrow();
    expect(received.length).toBe(1);
    expect(received[0].portalPositions).toEqual([{ x: 1, z: 2 }]);
  });

  it("stamps the level's quests onto the level entity and clears them on reset", () => {
    seedGameConfig();
    const quest = {
      id: "start-1",
      labelKey: "quests.startWave",
      labelParams: { count: 1 },
      counters: { wavesStarted: 1 },
    };
    useLevelStore
      .getState()
      .initializeLevelState(world, { ...levelData, quests: [quest] }, 1);
    expect(world.queryFirst(IsLevel)?.get(LevelQuests)).toEqual([quest]);

    useLevelStore.getState().resetLevelState(world);
    expect(world.queryFirst(IsLevel)).toBeUndefined();
  });
});

describe("useLevelStore tile blockage on the level entity", () => {
  afterEach(() => {
    useLevelStore.getState().resetLevelState(world);
    useGameStore.setState({
      tileSize: 0,
      towerTypes: null,
      enemyTypes: null,
      enemyUpgrades: null,
    });
  });

  it("has no level entity (and no blockage) before a level loads", () => {
    expect(world.queryFirst(IsLevel)).toBeUndefined();
    // The placement check stays usable (and unblocked) pre-load: with no
    // blockage and no towers, every tile is free.
    expect(
      getTilePlacementState({ gridX: 0, gridZ: 0, blockage: null, towers: [] })
        .isBlocked
    ).toBe(false);
  });

  it("is precomputed on level load and drives the placement check", () => {
    seedGameConfig();
    useGameStore.setState({ pathWidth: 1 });

    state().initializeLevelState(world, levelData, 1);

    // The blockage rides the world's `IsLevel` entity now (the store keeps no
    // mirror), so the load's precomputed masks are read off the entity.
    const blockage = world.queryFirst(IsLevel)?.get(LevelBlockage) ?? null;
    expect(blockage).not.toBe(null);
    // Tile (2,2) holds the level's spawn waypoint (0,1) at its corner, so it
    // is blocked by the precomputed path mask alone (no tower placed).
    expect(
      getTilePlacementState({ gridX: 2, gridZ: 2, blockage, towers: [] })
        .isOnPath
    ).toBe(true);
    expect(
      getTilePlacementState({ gridX: 2, gridZ: 2, blockage, towers: [] })
        .isBlocked
    ).toBe(true);
    // A tile far from the path is free until a tower lands on it.
    expect(
      getTilePlacementState({ gridX: 0, gridZ: 0, blockage, towers: [] })
        .isBlocked
    ).toBe(false);
  });
});
