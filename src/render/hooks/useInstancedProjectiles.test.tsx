import { setTestStatus } from "@/testing/status";
import ReactThreeTestRenderer from "@react-three/test-renderer";
import { useEffect, useState } from "react";
import type { ReactElement } from "react";
import * as THREE from "three";
import { beforeEach, describe, expect, it } from "vitest";

import { WorldProvider } from "koota/react";

import { SimulationClockProvider } from "../contexts/SimulationClockContext";
import { levelActions } from "../../game/ecs/actions/levelActions";
import { getEnemySnapshots } from "../../game/ecs/selectors/enemySnapshots";
import { enemyActions } from "../../game/ecs/actions/enemyActions";
import {
  projectileActions,
  type ProjectileSpawnParams,
} from "../../game/ecs/actions/projectileActions";
import { runProjectiles } from "../../game/ecs/systems/projectileSystem";
import { world } from "../../game/ecs/world";
import { useGameStore } from "../../app/stores/useGameStore";
import { useLevelStore } from "../../app/stores/useLevelStore";
import type { Enemy } from "../../game/types/game";
import { getPlanetRadius } from "../../game/level/planetSurfaceMapping";
import { patchInstancedTrailFade } from "../graphics/instancedTrailFadePatch";
import {
  computeTrailPose,
  useInstancedProjectiles,
} from "./useInstancedProjectiles";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

type TestApi = ReturnType<typeof useInstancedProjectiles>;

let api: TestApi | null = null;

const TestScene = (): ReactElement => {
  // Pools init in a post-mount effect, so re-render once after mount (RTTR wouldn't on its own).
  const [, setTick] = useState(0);
  useEffect(() => {
    setTick((t) => t + 1);
  }, []);

  api = useInstancedProjectiles({
    defaultColor: "#ffffff",
  });
  return <>{api.InstancedProjectiles}</>;
};

// Flat (0, 0) on the zero-sized level maps to world (0, 0.6, 0): pole surface (0, 0.2, 0) + 0.4 size offset along +Y.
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

// Drives both the sim (`runProjectiles`) and the view (a renderer frame runs its pool-slot sync).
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
        // Wide hit radius: the 1-second test frames must land within it.
        { hitThreshold: 20, beamDuration: 0.15 }
      );
      await renderer.advanceFrames(1, 1);
    }
  });
};

beforeEach(() => {
  useLevelStore.getState().resetLevelState(world);
  setTestStatus("playing");
  enemyActions(world).clearAllEnemies();
  projectileActions(world).clearProjectiles();
  // The sim reads statics from the `IsLevel` entity; a zero-sized level maps every flat point to the pole.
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

    // The center is half the streak length back along the travel direction.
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
      // The first frame grabs the trail slot in the view's R3F frame.
      await advance(renderer, 1);
      expect(api!.getTrailPoolStats()!.inUse).toBe(1);

      // Six 1-second frames at speed 15 reach the 20-wide hit radius.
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

      // Advance a renderer frame without stepping the sim: the beam is removed the frame it's fired.
      spawnAtEnemy({ projectileType: "beam", id: 1 });
      await renderer.advanceFrames(1, 1);
      expect(api!.getActiveProjectiles()).toHaveLength(1);
      expect(api!.getTrailPoolStats()!.inUse).toBe(0);

      // The chain bolt's lightning channel is its motion visual (no trail). A distinct id avoids rebinding the first projectile's entity.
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
      // A real (non-collapsing) field: a zero-sized level would map every flat point to the bolt's start.
      useGameStore.setState({ tileSize: 1 });
      // The sim reads statics from the `IsLevel` entity, so the change must land there too.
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

      spawnAtEnemy({ projectileType: "chain", speed: 7 });

      // The target escapes the flight line on the first frame: a bolt that kept the launch direction would never reach it.
      enemyActions(world).updateEnemy(1, { z: 40 });
      // The bolt re-aims every frame at full speed: ~75 units takes ~11 frames.
      await advance(renderer, 11);
      // The end flash holds a few frames before the bolt vanishes (not removed on the strike frame).
      await advance(renderer, 9);
      expect(api!.getActiveProjectiles()).toHaveLength(0);
    } finally {
      await renderer.unmount();
    }
  });

  it("never draws the previous arc's leftover segments (no ghost legs)", async () => {
    const renderer = await createRenderer();
    try {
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

      // Three chained enemies ~5 units apart: the first arc grows to 3 legs.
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
      await advance(renderer, 25);
      expect(api!.getActiveProjectiles()).toHaveLength(0);
      const healthOf = (enemyId: number): number =>
        getEnemySnapshots(world).find((enemy) => enemy.id === enemyId)
          ?.health ?? 100;
      // Every struck enemy took its hit (10 / 7 / 5); none died, so none was skipped.
      expect(healthOf(1)).toBeLessThanOrEqual(90);
      expect(healthOf(2)).toBeLessThanOrEqual(93);
      expect(healthOf(3)).toBeLessThanOrEqual(95);
      expect(api!.getActiveProjectiles()).toHaveLength(0);
      const geometries = arcGeometries();
      expect(geometries).toHaveLength(8);
      // The last arc's slot is still capped at its 3-leg extent.
      const longSlot = geometries.findIndex(
        (g) => g.core.instanceCount === 33
      );
      expect(longSlot).toBeGreaterThanOrEqual(0);

      // A new 1-leg bolt reuses that slot (LIFO); its first frame must zero the leftover slots, else ghost legs render.
      spawnAtEnemy({
        projectileType: "chain",
        speed: 7,
        damage: 10,
      });
      // The bind frame writes the pose into the reused slot, capping the geometry after one frame.
      await advance(renderer, 1);
      const active = api!.getActiveProjectiles();
      expect(active).toHaveLength(1);
      // The slot is the first free one (LIFO, so the last).
      const slot = geometries[geometries.length - 1];
      expect(slot.core.instanceCount).toBe(11);
      expect(slot.glow.instanceCount).toBe(11);
      const arr = (slot.core.getAttribute("instanceStart") as THREE.InterleavedBufferAttribute).array as Float32Array;
      // The long arc's leftover slots must be zero, not the old geometry.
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

      // Both strikes land in order (10, then the hop's 7).
      await advance(renderer, 25);
      const healthOf = (enemyId: number): number =>
        getEnemySnapshots(world).find((enemy) => enemy.id === enemyId)
          ?.health ?? 100;
      expect(healthOf(1)).toBeLessThanOrEqual(90);
      expect(healthOf(2)).toBeLessThanOrEqual(93);

      // The bolt holds its end flash a few frames, then vanishes.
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
      // The first frame grabs the trail slots for both spheres.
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
