import ReactThreeTestRenderer from "@react-three/test-renderer";
import { WorldProvider } from "koota/react";
import { describe, expect, it, vi } from "vitest";
import { BoxGeometry, type MeshStandardMaterial, type Group, type Mesh } from "three";

import { useGameStore } from "../../core/stores/useGameStore";
import { useLevelStore } from "../../core/stores/useLevelStore";
import { useLevelEditorStore } from "../../core/stores/useLevelEditorStore";
import { levelActions } from "../../core/ecs/actions/levelActions";
import { testWorld } from "../../core/ecs/world";
import { flatFieldToSphereSurface, getPlanetRadius } from "../../utils/planetSurfaceMapping";
import { tileToWorldCoordinate } from "../../utils/levelEditor";
import { WATER_VARIANTS } from "../../utils/tileOccupancy";
import { WaterSurface } from "./WaterSurface";

// The tile reads its palette from CSS custom properties, which require a DOM;
// the node test environment has none, so stub a constant colour.
vi.mock("../ui/lib/cssUtils", () => ({
  getCssColorValue: () => "#00ff00",
}));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

type Renderer = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

const gridSize = 20;
const tileSize = 1;
const pathYOffset = 0.05;
// The water top recess below the flush shore: the top face sits at the
// middle of the swell, 0.025 below the land surface.
const waterTopDepth = 0.025;
const gridX = 10;
const gridZ = 9;
// A partial variant (corner-nw): the water is the quarter at the inner corner,
// the land the remaining pentagon.
const partialVariantCode = WATER_VARIANTS.indexOf("corner-nw");

const setupStores = () => {
  useGameStore.setState({ tileSize, pathYOffset });
  useLevelStore.setState({ gridSize });
  useLevelEditorStore.setState({ hoveredTile: null });
  // The tile reads the level's statics from the world's `IsLevel` entity now
  // (the simulation and the view read the same source), so the test spawns
  // the level entity with the same grid size the store carries.
  levelActions(testWorld).spawnLevelEntity({
    run: 1,
    gridSize,
    radius: getPlanetRadius(gridSize, tileSize),
    gridOffset: 0,
    tileSize,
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
};

const getMeshes = (renderer: Renderer): Mesh[] =>
  renderer.scene
    .findAll((node) => node.type === "Mesh")
    .map((node) => node.instance as Mesh);

const findGroup = (renderer: Renderer): Group | null =>
  renderer.scene
    .findAll((node) => node.type === "Group")
    .map((node) => node.instance as Group)
    .find((g) => g.children.length === 2) ?? null;

// The mesh centre of the full-tile slab: the sphere surface point at the tile
// cell, recessed by the full path height (the top face is at the mid-swell
// level, pathYOffset/2 below the surface, and the slab is a full pathYOffset
// tall, so its centre is pathYOffset/2 further below that).
const expectedSlabCenter = () => {
  const worldX = tileToWorldCoordinate(gridX, gridSize, tileSize);
  const worldZ = tileToWorldCoordinate(gridZ, gridSize, tileSize);
  const radius = getPlanetRadius(gridSize, tileSize);
  const { surfacePoint, normal } = flatFieldToSphereSurface(
    worldX,
    worldZ,
    radius
  );
  return surfacePoint
    .clone()
    .addScaledVector(normal, -(waterTopDepth + pathYOffset / 2));
};

describe("WaterSurface", () => {
  it("renders one full-tile box slab recessed mid-swell below the flush shore", async () => {
    setupStores();
    const renderer = await ReactThreeTestRenderer.create(
      <WorldProvider world={testWorld}>
        <WaterSurface gridX={gridX} gridZ={gridZ} canPlace={false} />
      </WorldProvider>
    );

    try {
      const meshes = getMeshes(renderer);
      expect(meshes).toHaveLength(1);

      const mesh = meshes[0];
      // The full-tile slab is a box at tile size and the full path height,
      // subdivided on the top face so the idle ripple has vertices to swell.
      expect(mesh.geometry.type).toBe("BoxGeometry");
      expect((mesh.geometry as BoxGeometry).parameters.width).toBe(tileSize);
      expect((mesh.geometry as BoxGeometry).parameters.height).toBe(pathYOffset);

      // The slab sits on the sphere at the tile's cell, recessed so the top
      // face (the water surface) is mid-swell below the flush shore.
      expect(mesh.position.distanceTo(expectedSlabCenter())).toBeLessThan(1e-6);
    } finally {
      await renderer.unmount();
    }
  });

  it("renders a partial variant as a water slab plus a dry land slab", async () => {
    setupStores();
    const renderer = await ReactThreeTestRenderer.create(
      <WorldProvider world={testWorld}>
        <WaterSurface
          gridX={gridX}
          gridZ={gridZ}
          waterVariantCode={partialVariantCode}
          canPlace={false}
        />
      </WorldProvider>
    );

    try {
      const group = findGroup(renderer);
      expect(group).not.toBeNull();
      expect(group!.children).toHaveLength(2);

      const meshes = getMeshes(renderer);
      expect(meshes).toHaveLength(2);

      // In the group's local frame the water slab sits at the group origin
      // (the mid-swell level); the dry land slab rides up by WATER_TOP_DEPTH
      // (the water's recess below the flush shore) so its top face — a slab
      // half-height above its own origin — lands exactly on the land surface.
      const positions = meshes.map((m) => m.position.y).sort((a, b) => a - b);
      expect(positions[0]).toBeCloseTo(0, 10);
      expect(positions[1]).toBeCloseTo(waterTopDepth, 10);

      // The wet slab carries the per-tile animated water material (not a
      // shared standard material); the dry slab the seeded regolith.
      const water = meshes.find((m) => m.position.y <= 0)!;
      expect((water.material as MeshStandardMaterial).type).toBe("MeshStandardMaterial");
    } finally {
      await renderer.unmount();
    }
  });

  it("shows the shared can-place tint instead of animated water when hovered and placeable", async () => {
    setupStores();
    const renderer = await ReactThreeTestRenderer.create(
      <WorldProvider world={testWorld}>
        <WaterSurface
          gridX={gridX}
          gridZ={gridZ}
          canPlace
          isHovered
        />
      </WorldProvider>
    );

    try {
      // Hovered + placeable: a single full-tile slab carrying the shared
      // can-place tint (no per-tile animated water while highlighted).
      const meshes = getMeshes(renderer);
      expect(meshes).toHaveLength(1);
      const tint = meshes[0].material as MeshStandardMaterial;
      expect(tint.emissiveIntensity).toBeGreaterThan(0);

      // A second hovered tile reuses the identical shared material instance.
      const renderer2 = await ReactThreeTestRenderer.create(
        <WorldProvider world={testWorld}>
          <WaterSurface
            gridX={gridX + 1}
            gridZ={gridZ}
            canPlace
            isHovered
          />
        </WorldProvider>
      );
      try {
        expect(getMeshes(renderer2)[0].material).toBe(tint);
      } finally {
        await renderer2.unmount();
      }
    } finally {
      await renderer.unmount();
    }
  });

  it("tints both halves of a partial variant on hover", async () => {
    setupStores();
    const renderer = await ReactThreeTestRenderer.create(
      <WorldProvider world={testWorld}>
        <WaterSurface
          gridX={gridX}
          gridZ={gridZ}
          waterVariantCode={partialVariantCode}
          canPlace
          isHovered
        />
      </WorldProvider>
    );

    try {
      const meshes = getMeshes(renderer);
      expect(meshes).toHaveLength(2);
      // Both halves carry a highlight tint (no animated water while the
      // whole tile is highlighted), so the tile reads as one unit.
      for (const m of meshes) {
        expect((m.material as MeshStandardMaterial).emissiveIntensity).toBeGreaterThan(0);
      }
    } finally {
      await renderer.unmount();
    }
  });

  it("resolves editor hover from the store when the tile is the hovered one", async () => {
    setupStores();
    await ReactThreeTestRenderer.act(async () => {
      useLevelEditorStore.getState().setHoveredTile({ gridX, gridZ });
    });
    const renderer = await ReactThreeTestRenderer.create(
      <WorldProvider world={testWorld}>
        <WaterSurface
          gridX={gridX}
          gridZ={gridZ}
          canPlace
          editorMode
        />
      </WorldProvider>
    );
    const rendererOther = await ReactThreeTestRenderer.create(
      <WorldProvider world={testWorld}>
        <WaterSurface
          gridX={gridX + 1}
          gridZ={gridZ}
          canPlace
          editorMode
        />
      </WorldProvider>
    );

    try {
      // The hovered tile shows the tint; the neighbouring (unhovered) tile
      // keeps its per-tile animated water surface.
      const hovered = getMeshes(renderer)[0].material;
      const other = getMeshes(rendererOther)[0].material;
      expect(
        (hovered as MeshStandardMaterial).emissiveIntensity
      ).toBeGreaterThan(0);
      expect(other).not.toBe(hovered);
    } finally {
      await renderer.unmount();
      await rendererOther.unmount();
    }
  });

  it("keeps the idle water material tile-owned", async () => {
    setupStores();
    const renderer = await ReactThreeTestRenderer.create(
      <WorldProvider world={testWorld}>
        <WaterSurface gridX={gridX} gridZ={gridZ} canPlace={false} />
      </WorldProvider>
    );
    const renderer2 = await ReactThreeTestRenderer.create(
      <WorldProvider world={testWorld}>
        <WaterSurface
          gridX={gridX + 1}
          gridZ={gridZ}
          canPlace={false}
        />
      </WorldProvider>
    );

    try {
      const a = getMeshes(renderer)[0].material;
      const b = getMeshes(renderer2)[0].material;
      // Two idle water tiles: each owns its animated material instance (the
      // per-tile rippling surface is not shared).
      expect(a).not.toBe(b);
    } finally {
      await renderer.unmount();
      await renderer2.unmount();
    }
  });
});
