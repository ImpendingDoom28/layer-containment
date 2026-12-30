import { describe, expect, it, vi } from "vitest";
import {
  BoxGeometry,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from "three";

import {
  applyRubbleMatrices,
  buildRubbleMatrices,
} from "./PlanetTileDecorations";
import { RUBBLE_MODELS } from "../assets/models";
import { getPlanetRadius } from "../../game/level/planetSurfaceMapping";
import type { TileOccupancyMasks } from "../../game/level/tileOccupancy";

const makeOccupancy = (
  gridSize: number,
  pathTiles: { gridX: number; gridZ: number }[] = [],
  waterTiles: { gridX: number; gridZ: number }[] = []
): TileOccupancyMasks => {
  const size = gridSize * gridSize;
  const onPath = new Uint8Array(size);
  const water = new Uint8Array(size);
  const waterVariant = new Uint8Array(size);
  const canyon = new Uint8Array(size);
  for (const tile of pathTiles) {
    onPath[tile.gridZ * gridSize + tile.gridX] = 1;
  }
  for (const tile of waterTiles) {
    water[tile.gridZ * gridSize + tile.gridX] = 1;
  }
  return { gridSize, onPath, water, waterVariant, canyon };
};

const GRID_SIZE = 20;
const TILE_SIZE = 1;
// The land slabs are flush with the sphere, so rubble seats at radius R.
const PLANET_RADIUS = getPlanetRadius(GRID_SIZE, TILE_SIZE);
// The planet center sits at (0, 0.2 - R, 0).
const PLANET_CENTER = new Vector3(0, 0.2 - PLANET_RADIUS, 0);

const positionOf = (matrix: Matrix4): Vector3 =>
  new Vector3().setFromMatrixPosition(matrix);

const scaleOf = (matrix: Matrix4): number => {
  const scale = new Vector3();
  const position = new Vector3();
  const quaternion = new Quaternion();
  matrix.decompose(position, quaternion, scale);
  return scale.x;
};

describe("buildRubbleMatrices (deterministic rubble randomizer)", () => {
  const occupancy = makeOccupancy(GRID_SIZE);

  it("is deterministic: the same level always decorates identically", () => {
    const a = buildRubbleMatrices(occupancy, GRID_SIZE, TILE_SIZE, 0);
    const b = buildRubbleMatrices(occupancy, GRID_SIZE, TILE_SIZE, 0);
    expect(a.length).toBe(RUBBLE_MODELS.length);
    for (let variant = 0; variant < a.length; variant += 1) {
      expect(a[variant].length).toBe(b[variant].length);
      for (let i = 0; i < a[variant].length; i += 1) {
        expect(a[variant][i].matrix.elements).toEqual(
          b[variant][i].matrix.elements
        );
        expect(a[variant][i].color.r).toBeCloseTo(b[variant][i].color.r, 6);
        expect(a[variant][i].color.g).toBeCloseTo(b[variant][i].color.g, 6);
        expect(a[variant][i].color.b).toBeCloseTo(b[variant][i].color.b, 6);
      }
    }
  });

  it("scatters a sparse, non-empty set of props across all variants", () => {
    const perVariant = buildRubbleMatrices(occupancy, GRID_SIZE, TILE_SIZE, 0);
    const total = perVariant.reduce((sum, list) => sum + list.length, 0);
    expect(total).toBeGreaterThan(0);
    // Sparse: far fewer props than free tiles.
    expect(total).toBeLessThan(GRID_SIZE * GRID_SIZE * 0.5);
    for (const list of perVariant) {
      expect(list.length).toBeGreaterThan(0);
    }
  });

  it("never decorates path or water tiles", () => {
    const pathTiles = [{ gridX: 3, gridZ: 4 }];
    const waterTiles = [{ gridX: 7, gridZ: 12 }];
    const perVariant = buildRubbleMatrices(
      makeOccupancy(GRID_SIZE, pathTiles, waterTiles),
      GRID_SIZE,
      TILE_SIZE,
      0
    );

    // Nothing may fall inside the marked tiles' footprint.
    for (const tile of [...pathTiles, ...waterTiles]) {
      const centerX = -(GRID_SIZE * TILE_SIZE) / 2 + tile.gridX + TILE_SIZE / 2;
      const centerZ = -(GRID_SIZE * TILE_SIZE) / 2 + tile.gridZ + TILE_SIZE / 2;
      for (const list of perVariant) {
        for (const instance of list) {
          const position = positionOf(instance.matrix);
          const distance = Math.hypot(
            position.x - centerX,
            position.z - centerZ
          );
          expect(distance).toBeGreaterThan(0.5);
        }
      }
    }
  });

  it("seats every prop on the land's visible top face with a bounded scale", () => {
    const perVariant = buildRubbleMatrices(
      occupancy,
      GRID_SIZE,
      TILE_SIZE,
      0
    );
    for (const list of perVariant) {
      for (const instance of list) {
        // The model origin rests on the land surface (radius R from center).
        expect(
          positionOf(instance.matrix).distanceTo(PLANET_CENTER)
        ).toBeCloseTo(PLANET_RADIUS, 3);
        const scale = scaleOf(instance.matrix);
        expect(scale).toBeGreaterThanOrEqual(0.3);
        expect(scale).toBeLessThanOrEqual(0.55);
        // The color pitch is a small neutral tint around white.
        const { r, g, b } = instance.color;
        expect(r).toBeCloseTo(g, 6);
        expect(r).toBeCloseTo(b, 6);
        expect(r).toBeGreaterThanOrEqual(0.85);
        expect(r).toBeLessThanOrEqual(1.15);
      }
    }
  });
});

describe("applyRubbleMatrices (instance refresh)", () => {
  it("refreshes the instance data and recomputes the bounding sphere on every write", () => {
    const mesh = new InstancedMesh(
      new BoxGeometry(1, 1, 1),
      new MeshStandardMaterial(),
      3
    );
    const computeSpy = vi.spyOn(mesh, "computeBoundingSphere");
    const instances = buildRubbleMatrices(
      makeOccupancy(GRID_SIZE),
      GRID_SIZE,
      TILE_SIZE,
      0
    )[0].slice(0, 3);

    const versionBefore = mesh.instanceMatrix.version;
    applyRubbleMatrices(mesh, instances);
    expect(computeSpy).toHaveBeenCalledTimes(1);
    // Writing instance data bumps the attribute version.
    expect(mesh.instanceMatrix.version).toBeGreaterThan(versionBefore);
    // Color written and the sphere derived after the refresh.
    expect(mesh.instanceColor).not.toBeNull();
    expect(mesh.boundingSphere).not.toBeNull();

    // Writing again must refresh again — the sphere cannot go stale.
    applyRubbleMatrices(mesh, instances);
    expect(computeSpy).toHaveBeenCalledTimes(2);
  });
});
