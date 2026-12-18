import ReactThreeTestRenderer from "@react-three/test-renderer";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Mesh } from "three";

import { WorldProvider } from "koota/react";

import { FocusDim, FocusDimPrewarm } from "./FocusDim";
import { levelActions } from "../../../core/ecs/actions/levelActions";
import { towerActions } from "../../../core/ecs/actions/towerActions";
import { testWorld } from "../../../core/ecs/world";
import { useGameStore } from "../../../core/stores/useGameStore";
import { useLevelStore } from "../../../core/stores/useLevelStore";
import { getPlanetRadius } from "../../../utils/planetSurfaceMapping";

// IS_REACT_ACT_ENVIRONMENT is not typed on globalThis
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

type Uniforms = Record<string, { value: unknown }>;

const getFocusMesh = (
  renderer: Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>
): Mesh => renderer.scene.findByType("Mesh").instance as Mesh;

const getUniforms = (mesh: Mesh): Uniforms =>
  (mesh.material as unknown as { uniforms: Uniforms }).uniforms;

// `getPlanetRadius(4, 1) === 80`, so a tower at flat (0, 0) sits on the north
// pole: the surface disc is centred at world (0, 0.2, 0) with normal (0, 1, 0).
const expectTowerDisc = (uniforms: Uniforms, range: number) => {
  const center = uniforms["uCenter"].value as {
    x: number;
    y: number;
    z: number;
  };
  expect(center.x).toBeCloseTo(0);
  expect(center.y).toBeCloseTo(0.2);
  expect(center.z).toBeCloseTo(0);
  const normal = uniforms["uNormal"].value as {
    x: number;
    y: number;
    z: number;
  };
  expect(normal.x).toBeCloseTo(0);
  expect(normal.y).toBeCloseTo(1);
  expect(normal.z).toBeCloseTo(0);
  expect(uniforms["uRadius"].value).toBeCloseTo(range);
};

// Spawns a basic tower at the origin on `testWorld` and returns its id. The
// `basic` config (range / damage) is read from the game store's `towerTypes`
// by `toTowerSnapshot`, so the store is seeded first.
const spawnSelectedTower = (range: number, damage: number): number => {
  useGameStore.setState({
    tileSize: 1,
    // Only `relay` is indexed by the effective-stats helper; the record is
    // cast so the partial stub satisfies the store's full `TowerType` map.
    towerTypes: {
      basic: { range, damage },
      relay: { range: 0 },
    } as never,
  });
  useLevelStore.setState({ gridSize: 4 });
  const id = 1;
  towerActions(testWorld).spawnTower(id, "basic", 0, 0, 0, 0, false);
  return id;
};

describe("FocusDim", () => {
  beforeEach(() => {
    towerActions(testWorld).clearAllTowers();
    useLevelStore.setState({ gridSize: 4 });
    useGameStore.setState({
      tileSize: 1,
      towerTypes: {
        basic: { range: 3, damage: 10 },
        relay: { range: 0 },
      } as never,
    });
    // The dim reads the level's grid size from the world's `IsLevel` entity
    // (the simulation and the view read the same source), so the test spawns
    // the level entity with the same grid size the store carries.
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
    towerActions(testWorld).clearAllTowers();
    useGameStore.setState({ tileSize: 0, towerTypes: null });
    useLevelStore.setState({ gridSize: 0 });
    levelActions(testWorld).removeLevelEntity();
  });

  it("mounts a fullscreen overlay (a single 3-vertex clip-space triangle)", async () => {
    // A tower exists in the world but is not selected: the dim stays hidden
    // while the fade is at 0.
    spawnSelectedTower(3, 10);

    const renderer = await ReactThreeTestRenderer.create(
      <WorldProvider world={testWorld}>
        <FocusDim />
      </WorldProvider>
    );

    try {
      const mesh = getFocusMesh(renderer);
      // The mesh renders as one fullscreen triangle (3 vertices, no camera
      // transform) and starts hidden with no selection.
      expect(
        (mesh.geometry.getAttribute("position") as { count: number }).count
      ).toBe(3);
      await ReactThreeTestRenderer.act(async () => {
        await renderer.advanceFrames(1, 0.1);
      });
      expect(mesh.visible).toBe(false);
    } finally {
      renderer.unmount();
    }
  });

  it("sets the range disc from the selected tower and fades the dim in", async () => {
    spawnSelectedTower(3, 10);
    await ReactThreeTestRenderer.act(async () => {
      towerActions(testWorld).selectTower(1);
    });

    const renderer = await ReactThreeTestRenderer.create(
      <WorldProvider world={testWorld}>
        <FocusDim />
      </WorldProvider>
    );

    try {
      const mesh = getFocusMesh(renderer);
      const uniforms = getUniforms(mesh);

      // The disc is the tower's real range circle on the surface tangent plane
      // (the same disc the range ring draws), not a screen circle.
      expectTowerDisc(uniforms, 3);

      // The dim starts off and eases in on the render clock.
      await ReactThreeTestRenderer.act(async () => {
        await renderer.advanceFrames(1, 0.1);
      });
      expect(uniforms["uFade"].value as number).toBeGreaterThan(0);

      await ReactThreeTestRenderer.act(async () => {
        await renderer.advanceFrames(120, 0.1);
      });
      expect(uniforms["uFade"].value as number).toBeCloseTo(1, 3);
      expect(mesh.visible).toBe(true);
    } finally {
      renderer.unmount();
    }
  });

  it("mounts a hidden prewarm sharing the dim's shader material", async () => {
    spawnSelectedTower(3, 10);

    const dimRenderer = await ReactThreeTestRenderer.create(
      <WorldProvider world={testWorld}>
        <FocusDim />
      </WorldProvider>
    );
    const prewarmRenderer = await ReactThreeTestRenderer.create(
      <WorldProvider world={testWorld}>
        <FocusDimPrewarm />
      </WorldProvider>
    );

    try {
      const dimMesh = getFocusMesh(dimRenderer);
      const prewarmMeshes = prewarmRenderer.scene
        .findAll((instance) => instance.type === "Mesh")
        .map((entry) => entry.instance) as unknown as Mesh[];
      expect(prewarmMeshes).toHaveLength(1);
      // The prewarm is hidden (never drawn) but holds the same material
      // instance as the dim, so the dim's shader program is in the scene
      // graph for the ShaderReadyGate to compile before the first selection.
      expect((prewarmMeshes[0].parent as { visible: boolean }).visible).toBe(
        false
      );
      expect(prewarmMeshes[0].material).toBe(dimMesh.material);
    } finally {
      dimRenderer.unmount();
      prewarmRenderer.unmount();
    }
  });

  it("fades the dim out and hides the mesh when the selection is cleared", async () => {
    spawnSelectedTower(3, 10);
    await ReactThreeTestRenderer.act(async () => {
      towerActions(testWorld).selectTower(1);
    });

    const renderer = await ReactThreeTestRenderer.create(
      <WorldProvider world={testWorld}>
        <FocusDim />
      </WorldProvider>
    );

    try {
      const mesh = getFocusMesh(renderer);
      const uniforms = getUniforms(mesh);

      await ReactThreeTestRenderer.act(async () => {
        await renderer.advanceFrames(120, 0.1);
      });
      expect(uniforms["uFade"].value as number).toBeCloseTo(1, 3);

      // Clearing the selection re-renders FocusDim (the `useQueryFirst`
      // subscription fires); wrapping in `act` flushes that re-render so the
      // next frame sees the cleared selection.
      await ReactThreeTestRenderer.act(async () => {
        towerActions(testWorld).selectTower(null);
      });

      await ReactThreeTestRenderer.act(async () => {
        await renderer.advanceFrames(120, 0.1);
      });
      expect(uniforms["uFade"].value as number).toBeCloseTo(0, 3);
      expect(mesh.visible).toBe(false);
    } finally {
      renderer.unmount();
    }
  });
});
