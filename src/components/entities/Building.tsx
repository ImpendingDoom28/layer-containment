import { FC, memo, useCallback, useEffect, useRef } from "react";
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
import { applyModelSurfaceGrain } from "../../utils/modelSurfaceGrain";
import { GUIDebugInfo } from "../gui/GUIDebugInfo";
import { ModelLoader } from "./ModelLoader";
import { PrimitiveBuilding } from "./PrimitiveBuilding";
import { registerBuildingIdleAnimation } from "./effects/buildingIdleRig";

type BuildingProps = {
  building: BuildingInstance;
};

// Shared scratch for the one-time fit math (buildings are placed a handful at
// a time; the box is reused and is not per-frame).
const _box = new Box3();

// Deterministic per-building yaw: up to ±15° of rotation hashed from the
// building id, so neighbouring buildings on a level do not all face the same
// way. Purely presentational (the occupancy logic is tile-based), and stable
// across renders. The amplitude (0.26 rad ≈ 15°) is the ceiling the hash
// lands inside; the kit fit shrinks the rotated model to stay within the
// configured `width`/`depth` footprint (a rotated square is wider than an
// axis-aligned one, and line of sight still uses the un-rotated rectangle), so
// the model never spills into neighbouring tiles.
const YAW_AMPLITUDE = 0.26;
const yawForBuilding = (buildingId: number): number => {
  // Golden-angle hash into [-1, 1], scaled to the amplitude — consecutive
  // building ids land at well-separated angles. The `- 1` recentres the
  // [0, 2) modulo result so the yaw is symmetric around straight.
  const unit = ((buildingId * 2.399963229728653) % (Math.PI * 2)) / Math.PI - 1;
  return unit * YAW_AMPLITUDE;
};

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
const prepareBuildingModel = (
  source: Object3D,
  width: number,
  depth: number,
  height: number,
  yaw: number
): Group => {
  const clone = bakeStaticModel(source, () => false);
  clone.traverse((child) => {
    if ((child as Partial<Mesh>).isMesh) {
      (child as Mesh).castShadow = true;
      (child as Mesh).receiveShadow = true;
    }
  });

  // Apply the per-building yaw on an intermediate wrapper (not the clone's own
  // rotation) so a `model` override whose root carries an authored Y rotation
  // keeps it — the yaw is added on top, not a replacement. Measuring the wrapper
  // gives the rotated bounds, so the fit below still keeps the model inside its
  // footprint.
  const yawGroup = new Group();
  yawGroup.rotation.y = yaw;
  yawGroup.add(clone);

  // Measure the baked clone in its own local space: center its x/z bounds and
  // lift its minimum y onto the ground before scaling, so the model always sits
  // on the tile centered on it regardless of how its root was authored.
  yawGroup.updateWorldMatrix(true, true);
  _box.setFromObject(yawGroup);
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
  // tile center. The scale lives on the outer group (above the yaw wrapper) so
  // the yaw is applied in the clone's unscaled space and the footprint fit is
  // unaffected by it.
  const group = new Group();
  group.scale.set(width / spanX, height / spanY, depth / spanZ);
  group.add(yawGroup);
  return group;
};

export const Building: FC<BuildingProps> = memo(({ building }) => {
  const { x, z, width, depth, height, shape, style, model } = building;

  // The building's own `model` override when it carries one, otherwise the
  // default kit model for its shape. Both are grounded at y = 0 and centered
  // on x/z, so the group only carries the position.
  const spec = model ?? BUILDING_MODELS[shape];
  const prepare = useCallback(
    (source: Object3D) => {
      const group = prepareBuildingModel(
        source,
        width,
        depth,
        height,
        yawForBuilding(building.id)
      );
      // The shared regolith grain weathers the building's armor so it reads as
      // stone sitting on the planet, matching the terrain tiles.
      applyModelSurfaceGrain(group);
      return group;
    },
    [width, depth, height, building.id]
  );

  // Register the loaded model with the shared idle-animation driver so its
  // emissive accents breathe on a per-building phase; unregister on unmount
  // (or model replacement). The cleanup also disposes the per-building
  // material clones.
  const idleCleanupRef = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      idleCleanupRef.current?.();
      idleCleanupRef.current = null;
    },
    []
  );
  const onModelReady = useCallback((object: Object3D | null) => {
    idleCleanupRef.current?.();
    idleCleanupRef.current = null;
    if (object == null) return;
    idleCleanupRef.current = registerBuildingIdleAnimation(building, object);
  }, [building]);

  // `"primitive"` renders the old plain colored box/cylinder (the pre-model
  // look); absent or `"kit"` renders the game-kit GLB model. The primitive is
  // left un-yawed: it is drawn at its configured `width`/`depth` with no
  // post-rotation fit, so rotating it would push its corners past the tile
  // (line of sight still uses the un-rotated rectangle). Only the kit model —
  // which is measured and fitted after its yaw — gets the per-building turn.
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
        onObjectReady={onModelReady}
        fallback={<PrimitiveBuilding building={building} />}
      />
      <GUIDebugInfo entity={building} offsetY={height + 0.3} />
    </group>
  );
});

Building.displayName = "Building";
