import {
  FC,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  memo,
} from "react";
import type { ThreeEvent } from "@react-three/fiber";
import type { Group, Object3D } from "three";
import {
  Color,
  CylinderGeometry,
  MeshStandardMaterial,
  SphereGeometry,
  TorusKnotGeometry,
  type BufferGeometry,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

import type { Tower as TowerInstance } from "../../core/types/game";
import { GUIDebugInfo } from "../gui/GUIDebugInfo";
import { DeadZoneDisc } from "./effects/DeadZoneDisc";
import { RangeFadeWall } from "./effects/RangeFadeWall";
import { RangeRing } from "./effects/RangeRing";
import { ContactShadow } from "./effects/ContactShadow";
import { TowerDischargeFX } from "./effects/TowerDischargeFX";
import { TowerFireFX } from "./effects/TowerFireFX";
import { registerTowerIdleAnimation } from "./effects/towerIdleRig";
import { TowerPlacementFX } from "./effects/TowerPlacementFX";
import { getPlacementDropHeight } from "./effects/towerPlacementRig";
import { TowerModel } from "./TowerModel";
import { restoreCloudShadowOnClones } from "../../utils/cloudShadow";
import { Vector3D } from "../../core/types/utils";
import { getCssColorValue } from "../ui/lib/cssUtils";
import { useLevelStatics } from "../../core/hooks/useLevelStatics";
import {
  selectedTowerTypeToPlaceSelector,
  tileSizeSelector,
  towerBaseRadiusSelector,
  towerHeightSelector,
  useGameStore,
} from "../../core/stores/useGameStore";
import {
  flatFieldToSphereSurface,
  getPlanetRadius,
  getSurfaceQuaternion,
} from "../../utils/planetSurfaceMapping";
import {
  FRUSTUM_CULLING_MARGIN,
  useFrustumCulling,
} from "../../core/hooks/useFrustumCulling";
import { useReducedMotion } from "../../core/hooks/useReducedMotion";
import { useGameSessionRuntimeOptional } from "../systems/GameSessionSystem";

const baseMaterial = new MeshStandardMaterial({ color: "#4b5563" });
const basePreviewMaterial = new MeshStandardMaterial({
  color: "#4b5563",
  transparent: true,
  opacity: 0.5,
});

let materialsInitialized = false;
const syncSharedMaterials = () => {
  if (materialsInitialized) return;
  const color = getCssColorValue("scene-gray-600");
  baseMaterial.color.set(color);
  basePreviewMaterial.color.set(color);
  materialsInitialized = true;
};

// One base cylinder per (radius, height): same-config instances share buffers.
let baseGeometry: CylinderGeometry | null = null;
let baseGeometryKey: string | null = null;
const getBaseGeometry = (
  towerBaseRadius: number,
  towerHeight: number
): CylinderGeometry => {
  const key = `${towerBaseRadius}|${towerHeight}`;
  if (!baseGeometry || baseGeometryKey !== key) {
    baseGeometry?.dispose();
    baseGeometry = new CylinderGeometry(
      towerBaseRadius,
      towerBaseRadius * 1.2,
      towerHeight * 0.3,
      16
    );
    baseGeometryKey = key;
  }
  return baseGeometry;
};

type TowerProps = {
  tower: TowerInstance | null;
  isSelected?: boolean;
  /** Receives the clicked tower; a stable callback so the memo holds. */
  onTowerClick?: (tower: TowerInstance) => void;
  isPreview?: boolean;
  isInvalidPlacement?: boolean;
  /** Play the placement drop on mount; off for already-deployed scene towers. */
  playPlacementFX?: boolean;
  /** Range ring and combat (when set, includes relay adjacency buffs). */
  effectiveRange?: number;
  /** Reports the turret node; `null` on unmount or when the model has none. */
  onTurretNode?: (towerId: number, node: Object3D | null) => void;
  /** True while inside a corrupter's field: neither fires nor tracks. */
  disabled?: boolean;
};

type TowerContentProps = Omit<TowerProps, "tower"> & { tower: TowerInstance };

export const Tower = ({ tower, ...props }: TowerProps) =>
  tower ? <TowerContent tower={tower} {...props} /> : null;

const TowerContent: FC<TowerContentProps> = memo(
  ({
    tower,
    onTowerClick,
    isSelected = false,
    isPreview = false,
    isInvalidPlacement = false,
    playPlacementFX,
    effectiveRange,
    onTurretNode,
    disabled = false,
  }) => {
    syncSharedMaterials();
    // Scenes without a game session have no combat system, so the deploy mark
    // is skipped.
    const sessionRuntime = useGameSessionRuntimeOptional();
    const markTowerDeploying = sessionRuntime
      ? sessionRuntime.markTowerDeploying
      : undefined;
    const towerBaseRadius = useGameStore(towerBaseRadiusSelector);
    const towerHeight = useGameStore(towerHeightSelector);
    const { gridSize } = useLevelStatics();
    const tileSize = useGameStore(tileSizeSelector);
    // Overhanging parts must not swallow a click aimed at a neighbouring tile.
    const isPlacing = useGameStore(selectedTowerTypeToPlaceSelector) !== null;
    const reducedMotion = useReducedMotion();
    const towerBasePosition: Vector3D = [0, towerBaseRadius, 0];

    const groupRef = useRef<Group>(null);
    // Turret node, kept locally for the firing feedback.
    const turretNodeRef = useRef<Object3D | null>(null);
    const barrelNodeRef = useRef<Object3D | null>(null);
    // Yaw before the turret's model is replaced, so the rebuilt model restores it.
    const lastTurretYawRef = useRef<number | null>(null);
    useFrustumCulling(groupRef, isPreview ? 0 : FRUSTUM_CULLING_MARGIN);

    const idleCleanupRef = useRef<(() => void) | null>(null);
    // The drop group: a freshly placed tower animates it down from above.
    const dropGroupInstanceRef = useRef<Group | null>(null);
    const [dropGroup, setDropGroup] = useState<Group | null>(null);
    const onDropGroupRef = useCallback((group: Group | null) => {
      dropGroupInstanceRef.current = group;
      setDropGroup(group);
    }, []);
    // `false` when the drop has settled.
    const [isDropping, setIsDropping] = useState(
      () => !isPreview && tower != null && playPlacementFX !== false
    );

    useLayoutEffect(() => {
      // Pre-position at the drop height before the first paint.
      const group = dropGroupInstanceRef.current;
      if (group && !reducedMotion && isDropping) {
        group.position.y = getPlacementDropHeight(towerBaseRadius);
      }
    }, [reducedMotion, isDropping, towerBaseRadius]);

    useEffect(() => {
      // Unmounted before settling: restore the rest pose.
      return () => {
        const group = dropGroupInstanceRef.current;
        if (group) {
          group.position.y = 0;
          group.scale.y = 1;
        }
      };
    }, []);

    // A layout effect so the deploy mark lands before the next frame's combat
    // tick — a freshly placed tower can never fire while in the air.
    const towerId = tower?.id;
    useLayoutEffect(() => {
      if (!isDropping || towerId == null || !markTowerDeploying) return;
      markTowerDeploying(towerId, true);
      return () => markTowerDeploying(towerId, false);
    }, [isDropping, towerId, markTowerDeploying]);

    const onModelReady = useCallback(
      (object: Object3D | null) => {
        if (isPreview || !tower) return;
        idleCleanupRef.current?.();
        idleCleanupRef.current = null;
        if (object == null) {
          if (turretNodeRef.current) {
            lastTurretYawRef.current = turretNodeRef.current.rotation.y;
          }
          turretNodeRef.current = null;
          barrelNodeRef.current = null;
          onTurretNode?.(tower.id, null);
          return;
        }
        const turret =
          tower.muzzle?.turretNode != null
            ? object.getObjectByName(tower.muzzle.turretNode)
            : undefined;
        const node = turret ?? null;
        // Restore the last yaw on variant change so the barrel does not snap.
        if (node && lastTurretYawRef.current != null) {
          node.rotation.y = lastTurretYawRef.current;
        }
        lastTurretYawRef.current = null;
        turretNodeRef.current = node;
        barrelNodeRef.current =
          node != null && tower.muzzle?.barrelNode != null
            ? node.getObjectByName(tower.muzzle.barrelNode) ?? null
            : null;
        onTurretNode?.(tower.id, node);
        idleCleanupRef.current = registerTowerIdleAnimation(tower, object);
        // The idle rig cloned the emissive materials (three's `Material.copy`
        // drops `onBeforeCompile`), so re-attach the cloud shadow on the clones.
        restoreCloudShadowOnClones(object, getPlanetRadius(gridSize, tileSize));
      },
      [isPreview, tower, onTurretNode, gridSize, tileSize]
    );

    const sharedBaseGeometry = getBaseGeometry(towerBaseRadius, towerHeight);

    const footing = useMemo(() => {
      const r = getPlanetRadius(gridSize, tileSize);
      const { surfacePoint, normal } = flatFieldToSphereSurface(
        tower?.x ?? 0,
        tower?.z ?? 0,
        r
      );
      return {
        position: surfacePoint,
        quaternion: getSurfaceQuaternion(normal),
      };
    }, [tower?.x, tower?.z, gridSize, tileSize]);

    const towerColor =
      isPreview && isInvalidPlacement
        ? getCssColorValue("destructive")
        : tower.color;
    const previewOpacity = isPreview ? 0.5 : 1;
    let previewEmissiveIntensity: number;
    if (isPreview) {
      previewEmissiveIntensity = 0.1;
    } else if (isSelected) {
      previewEmissiveIntensity = 0.5;
    } else {
      previewEmissiveIntensity = 0.2;
    }

    const topShape = tower.topShape ?? "cone";
    const bodyWidthScale = tower.bodyWidthScale ?? 1.0;
    const topScale = tower.topScale ?? 1.0;
    const bodyRadius = towerBaseRadius * 0.8 * bodyWidthScale;

    const bodyTopY =
      towerHeight * 0.3 + towerHeight * 0.35 + towerHeight * 0.35;

    let topY: number;
    let topHeight: number;
    if (topShape === "cone") {
      topHeight = towerHeight * 0.3 * topScale;
      topY = bodyTopY + topHeight / 2;
    } else if (topShape === "sphere") {
      const radius = towerBaseRadius * 0.4 * topScale;
      topY = bodyTopY + radius;
    } else if (topShape === "cylinder") {
      topHeight = towerHeight * 0.2 * topScale;
      topY = bodyTopY + topHeight / 2;
    } else if (topShape === "coil") {
      topHeight = towerHeight * 0.25 * topScale;
      topY = bodyTopY + topHeight / 2;
    } else {
      topHeight = towerHeight * 0.1 * topScale;
      topY = bodyTopY + topHeight / 2;
    }

    // Body and top share the tower colour: one baked mesh per tower.
    const bodyCenterY = towerHeight * 0.3 + towerHeight * 0.35;
    const mergedBodyTop = useMemo(() => {
      const parts: BufferGeometry[] = [
        new CylinderGeometry(bodyRadius, bodyRadius, towerHeight * 0.7, 16).translate(
          0,
          bodyCenterY,
          0
        ),
      ];
      const bake = (geometry: BufferGeometry): BufferGeometry =>
        geometry.translate(0, topY, 0);
      if (topShape === "cone") {
        parts.push(
          bake(
            new CylinderGeometry(
              0,
              towerBaseRadius * 0.6 * topScale,
              towerHeight * 0.3 * topScale,
              8
            )
          )
        );
      } else if (topShape === "sphere") {
        parts.push(
          bake(new SphereGeometry(towerBaseRadius * 0.4 * topScale, 16, 16))
        );
      } else if (topShape === "cylinder") {
        parts.push(
          bake(
            new CylinderGeometry(
              towerBaseRadius * 0.6 * topScale,
              towerBaseRadius * 0.6 * topScale,
              towerHeight * 0.2 * topScale,
              16
            )
          )
        );
      } else if (topShape === "flat") {
        parts.push(
          bake(
            new CylinderGeometry(
              towerBaseRadius * 0.8 * topScale,
              towerBaseRadius * 0.8 * topScale,
              towerHeight * 0.1 * topScale,
              16
            )
          )
        );
      } else {
        parts.push(
          bake(
            new TorusKnotGeometry(
              towerBaseRadius * 0.3 * topScale,
              towerBaseRadius * 0.1 * topScale,
              64,
              8
            )
          )
        );
      }
      const merged = mergeGeometries(parts);
      parts.forEach((part) => part.dispose());
      return merged;
    }, [bodyRadius, bodyCenterY, topShape, topScale, topY, towerBaseRadius, towerHeight]);

    useEffect(() => {
      return () => {
        mergedBodyTop.dispose();
      };
    }, [mergedBodyTop]);

    const bodyTopMaterial = useMemo(() => {
      const material = new MeshStandardMaterial({
        color: towerColor,
        emissive: towerColor,
        emissiveIntensity: previewEmissiveIntensity,
        transparent: isPreview || disabled,
        opacity: previewOpacity,
      });
      if (disabled) {
        material.color.lerp(new Color("#8a94a6"), 0.6);
        material.opacity = 0.5;
        material.emissiveIntensity = 0.05;
      }
      return material;
    }, [towerColor, previewEmissiveIntensity, isPreview, previewOpacity, disabled]);

    useEffect(() => {
      return () => {
        bodyTopMaterial.dispose();
      };
    }, [bodyTopMaterial]);

    const baseMat = useMemo(() => {
      if (!disabled) return isPreview ? basePreviewMaterial : baseMaterial;
      const material = new MeshStandardMaterial({
        color: baseMaterial.color.clone(),
        transparent: true,
        opacity: 0.5,
      });
      material.color.lerp(new Color("#8a94a6"), 0.5);
      return material;
    }, [disabled, isPreview]);

    useEffect(() => {
      return () => {
        if (baseMat !== baseMaterial && baseMat !== basePreviewMaterial) {
          baseMat.dispose();
        }
      };
    }, [baseMat]);

    const towerBody = (
      <>
        <mesh
          position={towerBasePosition}
          geometry={sharedBaseGeometry}
          material={baseMat}
          castShadow
          receiveShadow
        />
        <mesh geometry={mergedBodyTop} material={bodyTopMaterial} castShadow receiveShadow />
      </>
    );

    return (
      <group
        ref={groupRef}
        userData={{ culledEntity: true }}
        position={footing.position}
        quaternion={footing.quaternion}
        onClick={
          isPreview || isPlacing
            ? undefined
            : (e: ThreeEvent<MouseEvent>) => {
                e.stopPropagation();
                onTowerClick?.(tower);
              }
        }
      >
        {/* In the footing group (not the drop group) so it stays tile-anchored
            while the placement drop animates. */}
        <ContactShadow radius={towerBaseRadius * 1.5} position={[0, 0.02, 0]} />
        {/* The drop group wraps the model; the selection indicators below stay
            tile-anchored and do not drop. */}
        <group ref={onDropGroupRef}>
          <TowerModel
            type={tower.type}
            model={tower.model}
            size={tileSize * 0.9}
            variant={
              isPreview
                ? isInvalidPlacement
                  ? "invalid"
                  : "preview"
                : disabled
                  ? "disabled"
                  : "solid"
            }
            // The LOD only pays off on the placed towers (the preview follows
            // the cursor, always near the camera); the disabled look keeps the
            // full detail so the discharge FX reads around it.
            lod={!isPreview && !disabled}
            planetRadius={getPlanetRadius(gridSize, tileSize)}
            fallback={towerBody}
            onModelReady={onModelReady}
          />
          {/* The placement preview never fires. */}
          {!isPreview && (
            <TowerFireFX
              tower={tower}
              color={tower.color}
              turretNodeRef={turretNodeRef}
              barrelNodeRef={barrelNodeRef}
              towerHeight={towerHeight}
            />
          )}
        </group>
        {/* Runs once on a freshly placed tower's mount. */}
        {isDropping && dropGroup != null && (
          <TowerPlacementFX
            dropGroup={dropGroup}
            dropHeight={getPlacementDropHeight(towerBaseRadius)}
            onDone={() => setIsDropping(false)}
          />
        )}
        {/* Discharge arcs are tile-anchored, so they don't ride the drop. */}
        {!isPreview && disabled && (
          <TowerDischargeFX baseRadius={towerBaseRadius} height={towerHeight} />
        )}
        {/* The wall sits a touch lower than the ring to avoid z-fighting. */}
        {isSelected && (effectiveRange ?? tower.range) > 0.01 && (
          <>
            <RangeRing
              range={effectiveRange ?? tower.range}
              position={[0, 0.1, 0]}
            />
            <RangeFadeWall
              range={effectiveRange ?? tower.range}
              position={[0, 0.02, 0]}
            />
          </>
        )}
        {/* Sits under the outer range ring so the gap to the disc is the
            tower's real firing band. */}
        {isSelected && (tower.minRange ?? 0) > 0.01 && (
          <DeadZoneDisc radius={tower.minRange ?? 0} position={[0, 0.06, 0]} />
        )}
        <GUIDebugInfo entity={tower} offsetY={towerHeight + 0.3} />
      </group>
    );
  }
);

TowerContent.displayName = "TowerContent";
