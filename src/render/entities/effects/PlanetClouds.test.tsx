import ReactThreeTestRenderer from "@react-three/test-renderer";
import { useThree } from "@react-three/fiber";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BackSide,
  type Mesh,
  PerspectiveCamera,
  ShaderMaterial,
  SphereGeometry,
  type Vector2,
  Vector3,
} from "three";

import { WorldProvider } from "koota/react";

import { PlanetClouds } from "./PlanetClouds";
import {
  CLOUD_DRIFT_SPEED,
  CLOUD_DRIFT_START,
  CLOUD_EDGE_WIDTH,
  CLOUD_FIELD_GLSL,
  CLOUD_SHADOW_PROJECTION_GLSL,
  CLOUD_SHADOW_STRENGTH,
  cloudFieldUniforms,
  cloudShadowUniforms,
} from "../../graphics/cloudShadow";
import { levelActions } from "../../../game/ecs/actions/levelActions";
import { setSimClock } from "../../contexts/simTimeBridge";
import type { SimClock } from "../../../game/session/types";
import { testWorld } from "../../../game/ecs/world";
import { useGameStore } from "../../../app/stores/useGameStore";
import {
  getPlanetRadius,
  getPlanetSphereMeshPositionY,
  KEY_LIGHT_POSITION,
} from "../../../game/level/planetSurfaceMapping";

// Not typed on globalThis.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// A minimal sim clock stub: the drift reads the bridge's `now()`, so the test
// controls the weather's time directly (the bridge is unregistered outside a
// session, and `getSimTime` reads 0 — the same as the menu pose).
const createStubSimClock = (time: () => number): SimClock => ({
  now: time,
  viewTime: time,
  timeScale: () => 1,
  isStopped: () => false,
  tick: () => undefined,
  dispose: () => undefined,
});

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
    cloudFieldUniforms.uCloudDriftRotation.value.set(
      Math.cos(CLOUD_DRIFT_START),
      Math.sin(CLOUD_DRIFT_START)
    );
    useGameStore.setState({ tileSize: 0 });
    levelActions(testWorld).removeLevelEntity();
  });

  it("mounts the cloud volume at the planet center without a shadow-map caster", async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <WorldProvider world={testWorld}>
        <PlanetClouds />
      </WorldProvider>
    );

    try {
      const mesh = getCloudMesh(renderer);
      // The sphere contains the cloud volume above the planet's surface.
      expect(mesh.geometry).toBeInstanceOf(SphereGeometry);
      // The shell casts no shadow map of its own: the board's cloud shade is
      // projected analytically (see `cloudShadow.ts`), so the mesh is a plain
      // ShaderMaterial sphere with no depth-material hook.
      expect(mesh.castShadow).toBe(false);
      expect(mesh.customDepthMaterial).toBeUndefined();
      // The shell rides the planet: centered on the planet's sphere center.
      const radius = getPlanetRadius(4, 1);
      expect(mesh.position.y).toBeCloseTo(
        getPlanetSphereMeshPositionY(radius),
        5
      );
      expect((mesh.material as ShaderMaterial).fragmentShader).toContain(
        CLOUD_FIELD_GLSL
      );
      expect(CLOUD_SHADOW_PROJECTION_GLSL).toContain("cloudDensityAt( shellHit )");
      for (const [name, uniform] of Object.entries(cloudFieldUniforms)) {
        expect(getUniforms(mesh)[name]).toBe(uniform);
      }
      expect(getUniforms(mesh)["uCloudEdgeWidth"].value).toBe(CLOUD_EDGE_WIDTH);
      expect(cloudShadowUniforms.uCloudEdgeWidth.value).toBeCloseTo(
        CLOUD_EDGE_WIDTH * 0.1
      );
      // Mounting the shell arms the analytical shade's on/off gate.
      expect(cloudShadowUniforms.uCloudShadowStrength.value).toBe(
        CLOUD_SHADOW_STRENGTH
      );
    } finally {
      await renderer.unmount();
    }
  });

  it("keeps the menu cloud layer visible when the camera descends below it", async () => {
    const camera = new PerspectiveCamera();
    camera.position.set(0, 10, 0);
    const renderer = await ReactThreeTestRenderer.create(
      <WorldProvider world={testWorld}>
        <PlanetClouds flyThrough />
      </WorldProvider>,
      { camera }
    );

    try {
      const mesh = getCloudMesh(renderer);
      const uniforms = getUniforms(mesh);
      expect((mesh.material as ShaderMaterial).side).toBe(BackSide);
      const cloudCamera = uniforms["uCloudCamera"].value as Vector3;

      await renderer.advanceFrames(1, 1);
      expect(cloudCamera.length()).toBeGreaterThan(1);
      expect(uniforms["uViewFade"].value).toBe(1);

      camera.position.y = 1;
      await renderer.advanceFrames(1, 1);
      expect(cloudCamera.length()).toBeLessThan(1);
      expect(uniforms["uViewFade"].value).toBe(1);
    } finally {
      await renderer.unmount();
    }
  });

  it("drifts the cloud field over time (visible layer and projection stay in phase)", async () => {
    // The weather is driven by the session's sim clock, so the test registers
    // a stub on the bridge and advances it (the scene clock is irrelevant).
    let simTime = 0;
    setSimClock(createStubSimClock(() => simTime));
    const renderer = await ReactThreeTestRenderer.create(
      <WorldProvider world={testWorld}>
        <PlanetClouds />
      </WorldProvider>
    );

    try {
      const mesh = getCloudMesh(renderer);
      const uniforms = getUniforms(mesh);
      const rotation = uniforms["uCloudDriftRotation"].value as Vector2;
      expect(rotation.angle()).toBeCloseTo(CLOUD_DRIFT_START);

      simTime = 10;
      await ReactThreeTestRenderer.act(async () => {
        await renderer.advanceFrames(1, 1);
      });

      expect(rotation.angle()).toBeCloseTo(
        CLOUD_DRIFT_START + 10 * CLOUD_DRIFT_SPEED
      );
      expect(cloudShadowUniforms.uCloudDriftRotation).toBe(
        uniforms["uCloudDriftRotation"]
      );

      const angle = rotation.angle();
      await renderer.advanceFrames(1, 1);
      expect(rotation.angle()).toBe(angle);
    } finally {
      await renderer.unmount();
      setSimClock(null);
    }
  });

  it("projects in the rotated cloud shell's frame", async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <WorldProvider world={testWorld}>
        <group position={[3, 0, 4]} rotation={[0, Math.PI / 2, 0]}>
          <PlanetClouds />
        </group>
      </WorldProvider>
    );

    try {
      await renderer.advanceFrames(1, 1);
      const mesh = getCloudMesh(renderer);
      const localCenter = mesh
        .getWorldPosition(new Vector3())
        .applyMatrix4(cloudShadowUniforms.uCloudWorldToLocal.value);
      expect(localCenter.length()).toBeCloseTo(0);
      const lightInShell = cloudShadowUniforms.uCloudLightDir.value;
      const [x, y, z] = KEY_LIGHT_POSITION;
      expect(
        lightInShell.distanceTo(new Vector3(-z, y, x).normalize())
      ).toBeCloseTo(0);
    } finally {
      await renderer.unmount();
    }
  });

  it("drifts on the wall clock outside a session (the menu)", async () => {
    // No session registered: the bridge reads nothing and the drift falls
    // back to the scene clock, so the menu's clouds keep crawling.
    setSimClock(null);
    const renderer = await ReactThreeTestRenderer.create(
      <WorldProvider world={testWorld}>
        <ClockCapture />
        <PlanetClouds />
      </WorldProvider>
    );

    try {
      const mesh = getCloudMesh(renderer);
      const uniforms = getUniforms(mesh);
      const rotation = uniforms["uCloudDriftRotation"].value as Vector2;
      expect(rotation.angle()).toBeCloseTo(CLOUD_DRIFT_START);

      await ReactThreeTestRenderer.act(async () => {
        sceneClock.elapsedTime = 10;
        await renderer.advanceFrames(1, 1);
      });

      expect(rotation.angle()).toBeCloseTo(
        CLOUD_DRIFT_START + 10 * CLOUD_DRIFT_SPEED
      );
    } finally {
      await renderer.unmount();
    }
  });
});
