import { FC, memo } from "react";

import {
  type BufferGeometry,
  BoxGeometry,
  CylinderGeometry,
  MeshStandardMaterial,
} from "three";

import type { Building as BuildingInstance } from "../../core/types/game";

type PrimitiveBuildingProps = {
  building: BuildingInstance;
};

// One material per building colour and one geometry per (shape, dimension)
// set, shared across all buildings of a level instead of one pair per mesh
// (same lifetime as the tower body material cache; never disposed).
const buildingMaterialCache = new Map<string, MeshStandardMaterial>();
const getBuildingMaterial = (color: string): MeshStandardMaterial => {
  const entry = buildingMaterialCache.get(color);
  if (entry) return entry;
  const material = new MeshStandardMaterial({ color });
  buildingMaterialCache.set(color, material);
  return material;
};

const buildingGeometryCache = new Map<string, BufferGeometry>();
const getBuildingGeometry = (building: BuildingInstance): BufferGeometry => {
  const key = `${building.shape}|${building.width}x${building.depth}x${building.height}`;
  const entry = buildingGeometryCache.get(key);
  if (entry) return entry;
  const geometry =
    building.shape === "cylinder"
      ? new CylinderGeometry(
          building.width / 2,
          building.width / 2,
          building.height,
          16
        )
      : new BoxGeometry(building.width, building.height, building.depth);
  buildingGeometryCache.set(key, geometry);
  return geometry;
};

// The old plain colored box/cylinder building, kept as the `"primitive"`
// render style so a level can opt out of the kit model. Grounded at y = 0 and
// centered on x/z (the mesh sits at half its height), matching the kit model's
// rest transform.
export const PrimitiveBuilding: FC<PrimitiveBuildingProps> = memo(
  ({ building }) => {
    const yPosition = building.height / 2;

    return (
      <mesh
        position={[0, yPosition, 0]}
        geometry={getBuildingGeometry(building)}
        material={getBuildingMaterial(building.color)}
        castShadow
        receiveShadow
      />
    );
  }
);

PrimitiveBuilding.displayName = "PrimitiveBuilding";