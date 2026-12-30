import { FC, memo, useCallback, useEffect, useRef } from "react";
import {
  Box3,
  Group,
  Mesh,
  Vector3,
  type Object3D,
} from "three";

import { BUILDING_MODELS } from "../assets/models";
import type { Building as BuildingInstance } from "../../game/types/game";
import { useLevelStatics } from "../../app/hooks/useLevelStatics";
import {
  tileSizeSelector,
  useGameStore,
} from "../../app/stores/useGameStore";
import { NEVER_EXCLUDE, bakeStaticModel } from "../graphics/bakeStaticModel";
import {
  applyCloudShadowToObject,
  restoreCloudShadowOnClones,
} from "../graphics/cloudShadow";
import { getPlanetRadius } from "../../game/level/planetSurfaceMapping";
import { GUIDebugInfo } from "../../ui/gui/GUIDebugInfo";
import { ModelLoader } from "./ModelLoader";
import { PrimitiveBuilding } from "./PrimitiveBuilding";
import { registerBuildingIdleAnimation } from "./effects/buildingIdleRig";

type BuildingProps = {
  building: BuildingInstance;
};

// Shared scratch for the one-time fit math (not per-frame).
const _box = new Box3();

// Deterministic per-building yaw (≤ ±15°), purely presentational. The kit fit
// shrinks the rotated model to stay within `width`/`depth` (a rotated square
// is wider), so it never spills into neighbouring tiles; line of sight still
// uses the un-rotated rectangle.
const YAW_AMPLITUDE = 0.26;
const yawForBuilding = (buildingId: number): number => {
  // Golden-angle hash: consecutive ids land at well-separated angles; the
  // `- 1` keeps the yaw symmetric around straight.
  const unit = ((buildingId * 2.399963229728653) % (Math.PI * 2)) / Math.PI - 1;
  return unit * YAW_AMPLITUDE;
};

// Center/ground the baked clone, then scale: y by height, x/z by the building's
// `width`/`depth` — a `model` override pointing at a differently-authored GLB
// (with its own root translation) still lands centered on the tile. Static
// meshes are baked into one mesh per material.
const prepareBuildingModel = (
  source: Object3D,
  width: number,
  depth: number,
  height: number,
  yaw: number
): Group => {
  const clone = bakeStaticModel(source, NEVER_EXCLUDE);
  clone.traverse((child) => {
    if ((child as Partial<Mesh>).isMesh) {
      (child as Mesh).castShadow = true;
      (child as Mesh).receiveShadow = true;
    }
  });

  // The yaw goes on a wrapper (added on top of an override's authored rotation,
  // not replacing it); measuring the wrapper gives the rotated bounds.
  const yawGroup = new Group();
  yawGroup.rotation.y = yaw;
  yawGroup.add(clone);

  // Center x/z and ground the minimum y before scaling, regardless of how the
  // root was authored.
  yawGroup.updateWorldMatrix(true, true);
  _box.setFromObject(yawGroup);
  const center = _box.getCenter(new Vector3());
  const size = _box.getSize(new Vector3());
  const spanX = Math.max(size.x, 1e-6);
  const spanZ = Math.max(size.z, 1e-6);
  const spanY = Math.max(size.y, 1e-6);
  // Shift by the measured offsets rather than replacing the position, so an
  // override's own root translation stays centered.
  clone.position.x -= center.x;
  clone.position.y -= _box.min.y;
  clone.position.z -= center.z;

  // The scale lives above the yaw wrapper so the footprint fit is unaffected
  // by the rotation.
  const group = new Group();
  group.scale.set(width / spanX, height / spanY, depth / spanZ);
  group.add(yawGroup);
  return group;
};

export const Building: FC<BuildingProps> = memo(({ building }) => {
  const { x, z, width, depth, height, shape, style, model } = building;

  // The `model` override when present, otherwise the default kit model.
  const spec = model ?? BUILDING_MODELS[shape];
  const { gridSize } = useLevelStatics();
  const tileSize = useGameStore(tileSizeSelector);
  const planetRadius = getPlanetRadius(gridSize, tileSize);
  const prepare = useCallback(
    (source: Object3D) => {
      const group = prepareBuildingModel(
        source,
        width,
        depth,
        height,
        yawForBuilding(building.id)
      );
      // Each building owns its material clones, so the shared kit-model parse
      // (and the HUD preview) is never shaded.
      applyCloudShadowToObject(group, planetRadius);
      return group;
    },
    [width, depth, height, building.id, planetRadius]
  );

  // The cleanup also disposes the per-building material clones.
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
    // The idle rig cloned ALL standard materials (three's `Material.copy` drops
    // `onBeforeCompile`), so re-attach the cloud shadow on the clones.
    restoreCloudShadowOnClones(object, planetRadius);
  }, [building, planetRadius]);

  // The primitive is left un-yawed: it has no post-rotation fit, so rotating it
  // would push its corners past the tile.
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
