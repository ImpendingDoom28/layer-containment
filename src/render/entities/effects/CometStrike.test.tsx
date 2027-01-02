import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ReactThreeTestRenderer from "@react-three/test-renderer";
import { WorldProvider } from "koota/react";

import {
  advanceReveal,
  armReveal,
} from "../../../game/ecs/systems/revealSystem";
import { world } from "../../../game/ecs/world";
import { useGameStore } from "../../../app/stores/useGameStore";
import { useLevelStore } from "../../../app/stores/useLevelStore";
import { CometReveal, IsLevel, LevelRun } from "../../../game/ecs/traits/level";
import type { LevelConfigData } from "../../../game/configs/levelConfig";
import { GameEvent } from "../../../game/types/enums/events";
import { gameEvents } from "../../../shared/eventEmitter";
import { CometStrike } from "./CometStrike";
import {
  flatCombatPointToWorldPosition,
  getPlanetRadius,
} from "../../../game/level/planetSurfaceMapping";
import { ROAD_CONTACT } from "../portalPose";

type StrikeProps = {
  seed: number;
  position: [number, number, number];
  onImpact: () => void;
  getStartedAt: () => number | undefined;
};
const fxProps = vi.hoisted(() => [] as StrikeProps[]);
vi.mock("./CometStrikeFX", () => ({
  CometStrikeFX: (props: StrikeProps) => {
    fxProps.push(props);
    return <group />;
  },
}));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// The stubs only need to be non-null for the early return to be skipped.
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

const fxCount = () => fxProps.length;

// The comet reveal lives on the world's `IsLevel` entity, keyed by `LevelRun`.
const getReveal = () => world.queryFirst(IsLevel)?.get(CometReveal) ?? null;
const getRun = () => world.queryFirst(IsLevel)?.get(LevelRun)?.run ?? 0;
const startReveal = (data = levelData) => {
  useLevelStore.getState().initializeLevelState(world, data, 1);
  armReveal(world);
  advanceReveal(world, 0);
};

const mount = () =>
  ReactThreeTestRenderer.create(
    <WorldProvider world={world}>
      <CometStrike />
    </WorldProvider>
  );

describe("CometStrike", () => {
  beforeEach(() => {
    fxProps.length = 0;
    seedGameConfig();
    useLevelStore.getState().resetLevelState(world);
  });

  afterEach(() => {
    useLevelStore.getState().resetLevelState(world);
    useGameStore.setState({
      tileSize: 0,
      towerTypes: null,
      enemyTypes: null,
      enemyUpgrades: null,
    });
  });

  it("shows every portal but leaves reveal timing to the simulation", async () => {
    startReveal();
    const run = getRun();
    const renderer = await mount();
    try {
      expect(fxCount()).toBe(2);
      fxProps[0].onImpact();
      expect(getReveal()).toEqual({ run, phase: "armed", startedAt: 0 });
      advanceReveal(world, 2.39);
      expect(getReveal()?.phase).toBe("armed");
      advanceReveal(world, 2.4);
      expect(getReveal()).toMatchObject({
        run,
        phase: "revealed",
        revealedAt: 2.4,
      });
    } finally {
      await renderer.unmount();
    }
  });

  it.each(["mount", "level entered"])(
    "uses the actual start height after empty paths on %s",
    async (entry) => {
      const raisedStarts = [{ x: -2, y: 0.4, z: 1 }, { x: 2, y: 0.9, z: -1 }];
      const level = {
        ...levelData,
        pathWaypoints: [[], [raisedStarts[0]], [], [raisedStarts[1]]],
      };
      if (entry === "mount") startReveal(level);
      const renderer = await mount();
      try {
        if (entry === "level entered") {
          await ReactThreeTestRenderer.act(async () => startReveal(level));
        }
        expect(fxCount()).toBe(2);
        for (const [i, start] of raisedStarts.entries()) {
          const expected = flatCombatPointToWorldPosition(
            start.x,
            start.z,
            start.y + useGameStore.getState().pathYOffset + ROAD_CONTACT,
            getPlanetRadius(level.gridSize, 1)
          );
          for (const [axis, value] of expected.toArray().entries()) {
            expect(fxProps[i].position[axis]).toBeCloseTo(value, 7);
          }
        }
      } finally {
        await renderer.unmount();
      }
    }
  );

  it("emits one punch per load, even with simultaneous strikes and stale callbacks", async () => {
    startReveal();
    const onPunch = vi.fn();
    const unsubscribe = gameEvents.on(GameEvent.COMET_IMPACT, onPunch);
    const renderer = await mount();
    try {
      const old = fxProps.slice();
      old[0].onImpact();
      old[1].onImpact();
      expect(onPunch).toHaveBeenCalledTimes(1);
      expect(onPunch).toHaveBeenCalledWith({ worldPosition: { x: 1, z: 2 } });
      await ReactThreeTestRenderer.act(async () => startReveal());
      expect(old[0].getStartedAt()).toBeUndefined();
      expect(fxProps[fxCount() - 2].seed).not.toBe(old[0].seed);
      old[0].onImpact();
      expect(onPunch).toHaveBeenCalledTimes(1);
      fxProps[fxCount() - 1].onImpact();
      fxProps[fxCount() - 2].onImpact();
      expect(onPunch).toHaveBeenCalledTimes(2);
    } finally {
      unsubscribe();
      await renderer.unmount();
    }
  });

  it("resumes an in-flight strike on remount without resetting its clock", async () => {
    startReveal();
    const first = await mount();
    await first.unmount();
    advanceReveal(world, 0.7);
    const before = fxCount();
    const second = await mount();
    try {
      expect(fxCount()).toBe(before + 2);
      expect(fxProps[before].getStartedAt()).toBe(0);
      expect(fxProps[0].seed).not.toBe(fxProps[1].seed);
      expect(fxProps[before].seed).toBe(fxProps[0].seed);
      expect(fxProps[before + 1].seed).toBe(fxProps[1].seed);
      expect(getReveal()?.phase).toBe("armed");
    } finally {
      await second.unmount();
    }
  });

  it("does not replay the strike after simulation has completed it", async () => {
    startReveal();
    advanceReveal(world, 3);
    const renderer = await mount();
    try {
      expect(fxCount()).toBe(0);
      expect(getReveal()?.phase).toBe("revealed");
    } finally {
      await renderer.unmount();
    }
  });

  it("does not arm a stale reveal from a previous level after a reset", async () => {
    startReveal();
    useLevelStore.getState().resetLevelState(world);
    expect(world.queryFirst(IsLevel)).toBeUndefined();
    const renderer = await mount();
    try {
      expect(getReveal()).toBeNull();
      expect(fxCount()).toBe(0);
    } finally {
      await renderer.unmount();
    }
  });
});
