import { FC, memo, useCallback } from "react";
import {
  Box3,
  Group,
  Mesh,
  Vector3,
  type Object3D,
} from "three";

import { BUILDING_MODELS } from "../../constants/models";
import type { Building as BuildingInstance } from "../../core/types/game";
import { bakeStaticModel } from "../../utils/bakeStaticModel";
import { GUIDebugInfo } from "../gui/GUIDebugInfo";
import { ModelLoader } from "./ModelLoader";
import { PrimitiveBuilding } from "./PrimitiveBuilding";

type BuildingProps = {
  building: BuildingInstance;
};

// Shared scratch for the one-time fit math (buildings are placed a handful at
// a time; the box is reused and is not per-frame).
const _box = new Box3();

// The kit models are authored at a 0.93 × 0.93 footprint and 1.0 tall,
// grounded at y = 0 and centered on x/z. The renderer centers and grounds the
// baked clone, then scales it: y by the building's height (so a building reads
// as a structure of the configured height) and x/z to the building's `width` /
// `depth`, so a wide or deep building stretches its footprint instead of
// overflowing the tile. The centering/grounding also keeps a `model` override
// that points at a differently-authored GLB (e.g. a tower model whose root
// carries its own translation) on the tile instead of offset from it. The
// model is fully static (no animation), so its same-material meshes are baked
// into one mesh per material.
const prepareBuildingModel = (source: Object3D, width: number, depth: number, height: number): Group => {
  const clone = bakeStaticModel(source, () => false);
  clone.traverse((child) => {
    if ((child as Partial<Mesh>).isMesh) {
      (child as Mesh).castShadow = true;
      (child as Mesh).receiveShadow = true;
    }
  });

  // Measure the baked clone in its own local space: center its x/z bounds and
  // lift its minimum y onto the ground before scaling, so the model always sits
  // on the tile centered on it regardless of how its root was authored.
  clone.updateWorldMatrix(true, true);
  _box.setFromObject(clone);
  const center = _box.getCenter(new Vector3());
  const size = _box.getSize(new Vector3());
  const spanX = Math.max(size.x, 1e-6);
  const spanZ = Math.max(size.z, 1e-6);
  const spanY = Math.max(size.y, 1e-6);
  // The measured bounds already include the clone's current translation, so
  // shift by the measured offsets rather than replacing the position — a model
  // override whose root carries its own translation stays centered instead of
  // being snapped to the tile by its old offset.
  clone.position.x -= center.x;
  clone.position.y -= _box.min.y;
  clone.position.z -= center.z;

  // Non-uniform scale: x/z fit the building's footprint, y its height. The
  // clone is now grounded and centered, so the scale grows it in place from the
  // tile center.
  const group = new Group();
  group.scale.set(width / spanX, height / spanY, depth / spanZ);
  group.add(clone);
  return group;
};

export const Building: FC<BuildingProps> = memo(({ building }) => {
  const { x, z, width, depth, height, shape, style, model } = building;

  // The building's own `model` override when it carries one, otherwise the
  // default kit model for its shape. Both are grounded at y = 0 and centered
  // on x/z, so the group only carries the position.
  const spec = model ?? BUILDING_MODELS[shape];
  const prepare = useCallback(
    (source: Object3D) => prepareBuildingModel(source, width, depth, height),
    [width, depth, height]
  );

  // `"primitive"` renders the old plain colored box/cylinder (the pre-model
  // look); absent or `"kit"` renders the game-kit GLB model.
  if (style === "primitive") {
    return (
      <group position={[x, 0, z]}>
        <PrimitiveBuilding building={building} />
        <GUIDebugInfo entity={building} offsetY={height + 0.3} />
      </group>
    );
  }

  return (
    <group position={[x, 0, z]}>
      <ModelLoader
        url={spec.url}
        node={spec.node}
        prepare={prepare}
        fallback={<PrimitiveBuilding building={building} />}
      />
      <GUIDebugInfo entity={building} offsetY={height + 0.3} />
    </group>
  );
});

Building.displayName = "Building";
