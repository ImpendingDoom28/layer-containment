import ReactThreeTestRenderer from "@react-three/test-renderer";
import { WorldProvider } from "koota/react";
import { describe, expect, it, vi } from "vitest";
import { BoxGeometry, type MeshStandardMaterial, type Group, type Mesh } from "three";

import { useGameStore } from "../../app/stores/useGameStore";
import { useLevelEditorStore } from "../../editor/useLevelEditorStore";
import { levelActions } from "../../game/ecs/actions/levelActions";
import { testWorld } from "../../game/ecs/world";
import { flatFieldToSphereSurface, getPlanetRadius } from "../../game/level/planetSurfaceMapping";
import { tileToWorldCoordinate } from "../../game/level/grid";
import { WATER_VARIANTS } from "../../game/level/tileOccupancy";
import { WaterSurface } from "./WaterSurface";

// CSS custom properties need a DOM; the node test environment has none.
vi.mock("../../ui/kit/lib/cssUtils", () => ({
  getCssColorValue: () => "#00ff00",
}));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

type Renderer = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

const gridSize = 20;
const tileSize = 1;
const pathYOffset = 0.05;
// Water top recess below the flush shore (mid-swell).
const waterTopDepth = 0.025;
const gridX = 10;
const gridZ = 9;
// Partial variant: water is the inner corner quarter, land the rest.
const partialVariantCode = WATER_VARIANTS.indexOf("corner-nw");

const setupStores = () => {
  useGameStore.setState({ tileSize, pathYOffset });
  useLevelEditorStore.setState({ hoveredTile: null });
  // The tile reads statics from the world's `IsLevel` entity.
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

// Mesh centre of the full-tile slab: the surface point recessed by
// waterTopDepth + pathYOffset / 2.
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
      // The top face is subdivided so the idle ripple has vertices to swell.
      expect(mesh.geometry.type).toBe("BoxGeometry");
      expect((mesh.geometry as BoxGeometry).parameters.width).toBe(tileSize);
      expect((mesh.geometry as BoxGeometry).parameters.height).toBe(pathYOffset);

      // The slab sits recessed so the top face is mid-swell below the shore.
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

      // The water slab sits at the group origin; the dry land slab rides up by
      // waterTopDepth so its top face lands on the land surface.
      const positions = meshes.map((m) => m.position.y).sort((a, b) => a - b);
      expect(positions[0]).toBeCloseTo(0, 10);
      expect(positions[1]).toBeCloseTo(waterTopDepth, 10);

      // The wet slab carries the per-tile animated water material.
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
      // Hovered + placeable: a single slab carrying the shared can-place tint.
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
      // Both halves carry a highlight tint so the tile reads as one unit.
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
      // Each idle water tile owns its animated material instance.
      expect(a).not.toBe(b);
    } finally {
      await renderer.unmount();
      await renderer2.unmount();
    }
  });
});
