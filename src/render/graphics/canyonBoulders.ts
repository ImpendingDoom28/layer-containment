import { type Quaternion, Vector3 } from "three";

import { hashGrid2D } from "../../game/level/tileGridHash";
import { sampleBasinFloorY, type CanyonWorldBBox } from "../../game/level/canyonBridges";
import { tileToWorldCoordinate } from "../../game/level/grid";
import {
  flatFieldToSphereSurface,
  getSurfaceQuaternion,
} from "../../game/level/planetSurfaceMapping";

export type BoulderSpec = {
  position: [number, number, number];
  radius: number;
};

// The layout is deterministic from the tile's grid hash, so the scene-level
// bake and the per-tile fallback place identical boulders.
export const buildBoulderLayout = (
  seed: number
): BoulderSpec[] => {
  const out: BoulderSpec[] = [];
  const count = 2 + (seed % 2);
  for (let i = 0; i < count; i++) {
    const u = hashGrid2D(seed, i);
    const v = hashGrid2D(seed + 7, i);
    const x = (u - 0.5) * 0.6;
    const z = (v - 0.5) * 0.6;
    const radius = 0.05 + hashGrid2D(seed + 13, i) * 0.07;
    out.push({ position: [x, radius * 0.4, z], radius });
  }
  return out;
};

export const getCanyonTileBoulderLayout = (
  gridX: number,
  gridZ: number
): BoulderSpec[] => buildBoulderLayout(hashGrid2D(gridX, gridZ));

export type CanyonBoulderTilePose = {
  gridX: number;
  gridZ: number;
  position: Vector3;
  quaternion: Quaternion;
};

// The basin-floor pose of every canyon tile.
export const getCanyonBoulderTilePoses = (
  canyons: Array<{ gridX: number; gridZ: number }>,
  gridSize: number,
  tileSize: number,
  radius: number,
  canyonBBox: CanyonWorldBBox
): CanyonBoulderTilePose[] => {
  const out: CanyonBoulderTilePose[] = [];
  for (const canyon of canyons) {
    if (
      canyon.gridX < 0 ||
      canyon.gridX >= gridSize ||
      canyon.gridZ < 0 ||
      canyon.gridZ >= gridSize
    ) {
      continue;
    }
    const worldX = tileToWorldCoordinate(canyon.gridX, gridSize, tileSize);
    const worldZ = tileToWorldCoordinate(canyon.gridZ, gridSize, tileSize);
    const floorY = sampleBasinFloorY(worldX, worldZ, canyonBBox, radius);
    const { normal } = flatFieldToSphereSurface(worldX, worldZ, radius);
    out.push({
      gridX: canyon.gridX,
      gridZ: canyon.gridZ,
      position: new Vector3(worldX, floorY, worldZ),
      quaternion: getSurfaceQuaternion(normal),
    });
  }
  return out;
};
