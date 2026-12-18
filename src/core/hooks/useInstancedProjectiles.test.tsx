import ReactThreeTestRenderer from "@react-three/test-renderer";
import { useEffect, useState } from "react";
import type { ReactElement } from "react";
import * as THREE from "three";
import { beforeEach, describe, expect, it } from "vitest";

import { WorldProvider } from "koota/react";

import { SimulationClockProvider } from "../contexts/SimulationClockContext";
import { levelActions } from "../ecs/actions/levelActions";
import { getEnemySnapshots } from "../ecs/selectors/enemySnapshots";
import { enemyActions } from "../ecs/actions/enemyActions";
import {
  projectileActions,
  type ProjectileSpawnParams,
} from "../ecs/actions/projectileActions";
import { runProjectiles } from "../ecs/systems/projectileSystem";
import { world } from "../ecs/world";
import { useGameStore } from "../stores/useGameStore";
import { useLevelStore } from "../stores/useLevelStore";
import type { Enemy } from "../types/game";
import { getPlanetRadius } from "../../utils/planetSurfaceMapping";
import { patchInstancedTrailFade } from "../../utils/instancedTrailFadePatch";
import {
  computeTrailPose,
  useInstancedProjectiles,
} from "./useInstancedProjectiles";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

type TestApi = ReturnType<typeof useInstancedProjectiles>;

let api: TestApi | null = null;

const TestScene = (): ReactElement => {
  // The instanced pools initialize in a post-mount effect and surface through
  // a ref read during render, so the scene must re-render once after mount
  // (the live app re-renders constantly; RTTR would not on its own).
  const [, setTick] = useState(0);
  useEffect(() => {
    setTick((t) => t + 1);
  }, []);

  api = useInstancedProjectiles({
    defaultColor: "#ffffff",
  });
  return <>{api.InstancedProjectiles}</>;
};

// The enemy sits at flat (0, 0) on the default (zero-sized) level, which maps
// to world (0, 0.6, 0): pole surface point (0, 0.2, 0) plus the 0.4 size
// offset along the +Y normal.
const baseEnemy = (): Enemy => ({
  id: 1,
  type: "basic",
  name: "E",
  health: 100,
  maxHealth: 100,
  speed: 1,
  reward: 3,
  color: "#fff",
  size: 0.4,
  healthLoss: 1,
  pathProgress: 0,
  pathIndex: 0,
  x: 0,
  z: 0,
  upgrades: [],
});

const spawnAtEnemy = (
  overrides: Partial<ProjectileSpawnParams> = {}
): number =>
  projectileActions(world).spawnProjectile({
    id: 1,
    towerId: 1,
    towerType: "basic",
    projectileType: "single",
    startX: 100,
    startY: 0.6,
    startZ: 0,
    targetX: 0,
    targetY: 0.6,
    targetZ: 0,
    targetId: 1,
    damage: 10,
    speed: 15,
    range: 120,
    color: "#3b82f6",
    ...overrides,
  });

const arcGeometries = () => api!.getArcGeometries();

// The sim steps the projectiles; the view binds/releases its pool slots in
// its own R3F frame. The test drives both: `runProjectiles` per frame, then
// one renderer frame (which runs the view's sync) so the pool stats and the
// bound projectile list reflect the frame just stepped.
const advance = async (
  renderer: { advanceFrames: (frames: number, delta: number) => Promise<void> },
  frames = 1
) => {
  await ReactThreeTestRenderer.act(async () => {
    for (let index = 0; index < frames; index += 1) {
      runProjectiles(
        world,
        {
          deltaSeconds: 1,
          simulationTimeSeconds: index + 1,
          canResolveGameplay: true,
        },
        // A wide hit radius so the 1-second test frames land within it — the
        // sim's hit check compares the projectile to the enemy's world
        // position.
        { hitThreshold: 20, beamDuration: 0.15 }
      );
      await renderer.advanceFrames(1, 1);
    }
  });
};

beforeEach(() => {
  useLevelStore.getState().resetLevelState(world);
  useGameStore.getState().setGameStatus("playing");
  enemyActions(world).clearAllEnemies();
  projectileActions(world).clearProjectiles();
  // The projectile system reads the level's static data (the planet radius,
  // the path waypoints) from the `IsLevel` entity — the same one the level
  // load spawns. A zero-sized level maps every flat point to the same pole,
  // which is what the trail/homing tests below expect.
  levelActions(world).spawnLevelEntity({
    run: 1,
    gridSize: 0,
    radius: getPlanetRadius(0, 1),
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
});

describe("computeTrailPose", () => {
  it("returns null for a stationary projectile", () => {
    expect(computeTrailPose(1, 2, 3, 0, 0, 0, 0.1)).toBeNull();
  });

  it("orients the streak along the travel direction, trailing behind the head", () => {
    const pose = computeTrailPose(10, 0.6, 0, -15, 0, 0, 0.1);
    expect(pose).not.toBeNull();
    if (!pose) return;

    // Speed 15 saturates the length cap of 0.8.
    expect(pose.length).toBeCloseTo(0.8);
    expect(pose.scale.x).toBeCloseTo(0.05);
    expect(pose.scale.y).toBeCloseTo(0.8);
    expect(pose.scale.z).toBeCloseTo(0.05);

    // The +Y head sits at the projectile position; the center is half the
    // streak length back along the travel direction.
    expect(pose.position.x).toBeCloseTo(10.4);
    expect(pose.position.y).toBeCloseTo(0.6);
    expect(pose.position.z).toBeCloseTo(0);

    // The quaternion maps the streak's +Y axis onto the travel direction.
    const head = new THREE.Vector3(0, 1, 0).applyQuaternion(pose.quaternion);
    expect(head.x).toBeCloseTo(-1);
    expect(head.y).toBeCloseTo(0);
    expect(head.z).toBeCloseTo(0);
  });

  it("clamps short streaks to the minimum length", () => {
    const pose = computeTrailPose(0, 0, 0, 0.1, 0, 0, 0.1);
    expect(pose).not.toBeNull();
    if (pose) expect(pose.length).toBeCloseTo(0.08);
  });
});

describe("patchInstancedTrailFade", () => {
  const makeShader = () => ({
    vertexShader:
      "void main() {\n#include <common>\n#include <begin_vertex>\n#include <project_vertex>\n}",
    fragmentShader:
      "void main() {\n#include <color_fragment>\n#include <emissivemap_fragment>\ngl_FragColor = vec4(1.0);\n}",
  });

  it("injects a head-to-tail fade driven by the local Y vertex attribute", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const shader = makeShader() as any;
    patchInstancedTrailFade(shader);

    expect(shader.vertexShader).toContain("varying float vTrailFade;");
    expect(shader.vertexShader).toContain("vTrailFade = position.y;");
    expect(shader.fragmentShader).toContain("varying float vTrailFade;");
    expect(shader.fragmentShader).toContain(
      "float trailFade = clamp( 0.5 + vTrailFade, 0.0, 1.0 );"
    );
    expect(shader.fragmentShader).toContain("diffuseColor.a *= trailFade;");
    expect(shader.fragmentShader).toContain(
      "totalEmissiveRadiance *= trailFade;"
    );
  });

  it("is idempotent", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const shader = makeShader() as any;
    patchInstancedTrailFade(shader);
    const vertexBefore = shader.vertexShader;
    const fragmentBefore = shader.fragmentShader;
    patchInstancedTrailFade(shader);
    expect(shader.vertexShader).toBe(vertexBefore);
    expect(shader.fragmentShader).toBe(fragmentBefore);
  });
});

describe("useInstancedProjectiles trails", () => {
  const createRenderer = async () =>
    ReactThreeTestRenderer.create(
      <WorldProvider world={world}>
        <SimulationClockProvider>
          <TestScene />
        </SimulationClockProvider>
      </WorldProvider>
    );

  it("acquires a trail slot for sphere projectiles and releases it on hit", async () => {
    const renderer = await createRenderer();
    try {
      enemyActions(world).spawnEnemy(baseEnemy());

      const before = api!.getTrailPoolStats()!;
      expect(before.inUse).toBe(0);
      expect(before.maxInstances).toBe(500);

      spawnAtEnemy();
      // The view binds its pool slots in its own R3F frame: the first frame
      // grabs the trail slot.
      await advance(renderer, 1);
      expect(api!.getTrailPoolStats()!.inUse).toBe(1);

      // Six 1-second frames at speed 15 bring the projectile from x=100 to
      // x=10, within the 20-wide hit radius of the enemy at x=0.
      await advance(renderer, 6);
      expect(api!.getActiveProjectiles()).toHaveLength(0);
      expect(api!.getTrailPoolStats()!.inUse).toBe(0);
    } finally {
      await renderer.unmount();
    }
  });

  it("does not allocate a trail slot for beams or chain bolts", async () => {
    const renderer = await createRenderer();
    try {
      enemyActions(world).spawnEnemy(baseEnemy());

      // The view binds a projectile in a renderer frame. Advance one without
      // stepping the sim (`advance` does both): the beam is removed by the sim
      // the frame it is fired, so the view must see it in a frame of its own.
      spawnAtEnemy({ projectileType: "beam", id: 1 });
      await renderer.advanceFrames(1, 1);
      expect(api!.getActiveProjectiles()).toHaveLength(1);
      expect(api!.getTrailPoolStats()!.inUse).toBe(0);

      // The arc bolt's own flickering lightning channel is its motion visual,
      // so it carries no separate trail streak (a solid sphere or rocket would).
      // A distinct id keeps the two projectiles apart — re-using id 1 would
      // rebind the first projectile's entity.
      spawnAtEnemy({ projectileType: "chain", id: 2 });
      await renderer.advanceFrames(1, 1);
      expect(api!.getActiveProjectiles()).toHaveLength(2);
      expect(api!.getTrailPoolStats()!.inUse).toBe(0);
    } finally {
      await renderer.unmount();
    }
  });

  it("re-aims a chain bolt at its target as it moves (arc-lightning homing)", async () => {
    const renderer = await createRenderer();
    try {
      // A real (non-collapsing) field: with a zero-sized level every flat
      // point maps to the same pole, so the target cannot be anywhere but the
      // bolt's start.
      useLevelStore.getState().setGridSize(10, 1);
      useLevelStore.getState().setPathWaypoints([
        [{ x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }],
      ]);
      useGameStore.setState({ tileSize: 1 });
      // The sim reads the level's static data (the planet radius, the path
      // waypoints) from the `IsLevel` entity, so the field change must land
      // there too — not just the store.
      levelActions(world).spawnLevelEntity({
        run: 1,
        gridSize: 10,
        radius: getPlanetRadius(10, 1),
        gridOffset: 0,
        tileSize: 1,
        pathWaypoints: [[{ x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }]],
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

      // The target starts at flat (30, 0) — ~30 world units from the bolt's
      // launch point.
      enemyActions(world).spawnEnemy({
        ...baseEnemy(),
        x: 30,
        z: 0,
        pathProgress: 10,
      });

      spawnAtEnemy({ projectileType: "chain", speed: 7 });

      // The target escapes out of the bolt's straight flight line (z = 40)
      // on the very first frame: with no target yet the bolt flies its
      // launch direction, and a bolt that kept that direction would never get
      // within the hit radius of the moved enemy.
      enemyActions(world).updateEnemy(1, { z: 40 });
      // The bolt re-aims at the live position every frame and closes in at
      // full speed: the ~75-unit separation takes ~11 1-second frames.
      await advance(renderer, 11);
      // The head reached the last (only) enemy: the chain is done, so the
      // bolt holds its end flash — the whole channel brightens — and vanishes
      // a few frames later instead of being removed on the strike frame.
      await advance(renderer, 9);
      expect(api!.getActiveProjectiles()).toHaveLength(0);
    } finally {
      await renderer.unmount();
    }
  });

  it("never draws the previous arc's leftover segments (no ghost legs)", async () => {
    const renderer = await createRenderer();
    try {
      useLevelStore.getState().setGridSize(10, 1);
      useLevelStore.getState().setPathWaypoints([
        [{ x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }],
      ]);
      useGameStore.setState({ tileSize: 1 });
      levelActions(world).spawnLevelEntity({
        run: 1,
        gridSize: 10,
        radius: getPlanetRadius(10, 1),
        gridOffset: 0,
        tileSize: 1,
        pathWaypoints: [[{ x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }]],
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

      // Three chained enemies ~5 units apart: the first arc grows to 3 legs
      // (tower → e1 → e2 → e3) before its end flash.
      enemyActions(world).spawnEnemy({
        ...baseEnemy(),
        x: 30,
        z: 0,
        pathProgress: 10,
      });
      enemyActions(world).spawnEnemy({
        ...baseEnemy(),
        id: 2,
        x: 35,
        z: 0,
        pathProgress: 10,
      });
      enemyActions(world).spawnEnemy({
        ...baseEnemy(),
        id: 3,
        x: 40,
        z: 0,
        pathProgress: 10,
      });

      spawnAtEnemy({
        projectileType: "chain",
        speed: 7,
        damage: 10,
        chainAdditionalHits: [
          { enemyId: 2, damage: 7 },
          { enemyId: 3, damage: 5 },
        ],
      });
      // Propagation + end flash are done: the arc slot is released.
      await advance(renderer, 25);
      expect(api!.getActiveProjectiles()).toHaveLength(0);
      const healthOf = (enemyId: number): number =>
        getEnemySnapshots(world).find((enemy) => enemy.id === enemyId)
          ?.health ?? 100;
      // The head propagated tower → e1 → e2 → e3: every struck enemy took
      // its hit (10 for e1, the 7-damage hop for e2, the 5-damage hop for
      // e3 — none of them died, so none of them was skipped as a dead
      // chain link).
      expect(healthOf(1)).toBeLessThanOrEqual(90);
      expect(healthOf(2)).toBeLessThanOrEqual(93);
      expect(healthOf(3)).toBeLessThanOrEqual(95);
      expect(api!.getActiveProjectiles()).toHaveLength(0);
      const geometries = arcGeometries();
      expect(geometries).toHaveLength(8);
      // The last arc's slot is still capped at its 3-leg extent
      // (3 × (8 main + 3 branch)).
      const longSlot = geometries.findIndex(
        (g) => g.core.instanceCount === 33
      );
      expect(longSlot).toBeGreaterThanOrEqual(0);

      // A new 1-leg bolt reuses that slot (the free stack is LIFO). Its first
      // frame must cap the geometry to its own extent and zero every slot
      // the long arc left behind — otherwise the renderer would draw the old
      // channel's segments (ghost legs).
      spawnAtEnemy({
        projectileType: "chain",
        speed: 7,
        damage: 10,
      });
      // The view binds the bolt in the frame after the sim spawns it (the
      // first frame only runs the sim), and the bind frame itself writes the
      // new bolt's pose into the reused slot — so the geometry is already
      // capped to the bolt's own extent after one frame.
      await advance(renderer, 1);
      const active = api!.getActiveProjectiles();
      expect(active).toHaveLength(1);
      // The view bound the bolt to its arc slot in its frame sync; the slot
      // is the first free one (the free stack is LIFO, so it is the last).
      const slot = geometries[geometries.length - 1];
      expect(slot.core.instanceCount).toBe(11);
      expect(slot.glow.instanceCount).toBe(11);
      const arr = (slot.core.getAttribute("instanceStart") as THREE.InterleavedBufferAttribute).array as Float32Array;
      // Sample the long arc's leftover slots (leg 2 and leg 3 ranges):
      // they must be zero, not the old geometry.
      for (const k of [11, 15, 20, 25, 30, 35, 40]) {
        expect(arr[6 * k]).toBe(0);
        expect(arr[6 * k + 5]).toBe(0);
      }
    } finally {
      await renderer.unmount();
    }
  });

  it("propagates a chain bolt through its targets and vanishes after the end flash", async () => {
    const renderer = await createRenderer();
    try {
      useLevelStore.getState().setGridSize(10, 1);
      useLevelStore.getState().setPathWaypoints([
        [{ x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }],
      ]);
      useGameStore.setState({ tileSize: 1 });
      levelActions(world).spawnLevelEntity({
        run: 1,
        gridSize: 10,
        radius: getPlanetRadius(10, 1),
        gridOffset: 0,
        tileSize: 1,
        pathWaypoints: [[{ x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }]],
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

      enemyActions(world).spawnEnemy({
        ...baseEnemy(),
        x: 30,
        z: 0,
        pathProgress: 10,
      });
      enemyActions(world).spawnEnemy({
        ...baseEnemy(),
        id: 2,
        x: 40,
        z: 0,
        pathProgress: 10,
      });

      spawnAtEnemy({
        projectileType: "chain",
        speed: 7,
        damage: 10,
        chainAdditionalHits: [{ enemyId: 2, damage: 7 }],
      });

      // The head propagates tower → first enemy → second enemy: both strikes
      // land in order (the damage is unchanged: 10, then the hop's 7).
      await advance(renderer, 25);
      const healthOf = (enemyId: number): number =>
        getEnemySnapshots(world).find((enemy) => enemy.id === enemyId)
          ?.health ?? 100;
      expect(healthOf(1)).toBeLessThanOrEqual(90);
      expect(healthOf(2)).toBeLessThanOrEqual(93);

      // The head reached the last enemy in the chain: the bolt holds its end
      // flash a few frames, then vanishes.
      await advance(renderer, 12);
      expect(api!.getActiveProjectiles()).toHaveLength(0);
    } finally {
      await renderer.unmount();
    }
  });

  it("releases every trail slot on clearAllProjectiles", async () => {
    const renderer = await createRenderer();
    try {
      enemyActions(world).spawnEnemy(baseEnemy());

      spawnAtEnemy();
      spawnAtEnemy({ id: 2, startX: 80, targetX: 20 });
      // The view binds its pool slots in its own R3F frame: the first frame
      // grabs the trail slots for both spheres.
      await advance(renderer, 1);
      expect(api!.getTrailPoolStats()!.inUse).toBe(2);

      projectileActions(world).clearProjectiles();
      await advance(renderer, 1);
      expect(api!.getTrailPoolStats()!.inUse).toBe(0);
      expect(api!.getActiveProjectiles()).toHaveLength(0);
    } finally {
      await renderer.unmount();
    }
  });
});
