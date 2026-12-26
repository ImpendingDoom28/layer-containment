import ReactThreeTestRenderer from "@react-three/test-renderer";
import { useThree } from "@react-three/fiber";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Mesh } from "three";
import { MeshDepthMaterial, SphereGeometry } from "three";

import { WorldProvider } from "koota/react";

import { PlanetClouds } from "./PlanetClouds";
import { levelActions } from "../../../core/ecs/actions/levelActions";
import { testWorld } from "../../../core/ecs/world";
import { useGameStore } from "../../../core/stores/useGameStore";
import {
  getPlanetRadius,
  getPlanetSphereMeshPositionY,
} from "../../../utils/planetSurfaceMapping";

// Not typed on globalThis.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// The test renderer never advances the THREE clock, so the test writes raw
// elapsed time directly before each frame.
let sceneClock: { elapsedTime: number };

const ClockCapture = () => {
  const clock = useThree((s) => s.clock) as unknown as { elapsedTime: number };
  sceneClock = clock;
  return null;
};

type Uniforms = Record<string, { value: unknown }>;

const getCloudMesh = (
  renderer: Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>
): Mesh => renderer.scene.findByType("Mesh").instance as Mesh;

const getUniforms = (mesh: Mesh): Uniforms =>
  (mesh.material as unknown as { uniforms: Uniforms }).uniforms;

describe("PlanetClouds", () => {
  beforeEach(() => {
    useGameStore.setState({ tileSize: 1 });
    levelActions(testWorld).spawnLevelEntity({
      run: 1,
      gridSize: 4,
      radius: getPlanetRadius(4, 1),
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

  afterEach(() => {
    useGameStore.setState({ tileSize: 0 });
    levelActions(testWorld).removeLevelEntity();
  });

  it("mounts a shadow-casting cloud shell with a custom depth material", async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <WorldProvider world={testWorld}>
        <PlanetClouds />
      </WorldProvider>
    );

    try {
      const mesh = getCloudMesh(renderer);
      // The shell is a sphere scaled to the cloud radius factor above the
      // planet's surface.
      expect(mesh.geometry).toBeInstanceOf(SphereGeometry);
      // It must cast into the shadow map and carry its own depth material so
      // the wispy fringe is discarded (the shadow reads as the cloud body).
      expect(mesh.castShadow).toBe(true);
      expect(mesh.customDepthMaterial).toBeInstanceOf(MeshDepthMaterial);
      // The shell rides the planet: centered on the planet's sphere center.
      const radius = getPlanetRadius(4, 1);
      expect(mesh.position.y).toBeCloseTo(
        getPlanetSphereMeshPositionY(radius),
        5
      );
    } finally {
      renderer.unmount();
    }
  });

  it("drifts the cloud field over time (visible layer and shadow stay in phase)", async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <WorldProvider world={testWorld}>
        <ClockCapture />
        <PlanetClouds />
      </WorldProvider>
    );

    try {
      const mesh = getCloudMesh(renderer);
      const uniforms = getUniforms(mesh);
      const driftBefore = uniforms["uDrift"].value as number;
      expect(driftBefore).toBe(0);

      await ReactThreeTestRenderer.act(async () => {
        sceneClock.elapsedTime = 10;
        await renderer.advanceFrames(1, 1);
      });

      // After the clock advances, the drift has moved past zero — the weather
      // crawls. The shadow depth material reads the same shared uniform, so it
      // stays in phase with the visible layer.
      expect(uniforms["uDrift"].value as number).toBeGreaterThan(0);
    } finally {
      renderer.unmount();
    }
  });
});