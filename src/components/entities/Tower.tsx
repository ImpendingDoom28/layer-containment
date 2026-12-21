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

// One base cylinder per (radius, height): every tower instance with the same
// level config shares the buffers instead of each allocating its own.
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
  /** Receives the clicked tower; the system passes its own stable callback
      through, so the tower's memo does not break on per-tower closures. */
  onTowerClick?: (tower: TowerInstance) => void;
  isPreview?: boolean;
  isInvalidPlacement?: boolean;
  /**
   * Play the placement drop on mount (default: every non-preview tower). Off
   * for scene towers that are already deployed (the main menu) — they appear
   * at rest and must not animate a drop.
   */
  playPlacementFX?: boolean;
  /** Range ring and combat (when set, includes relay adjacency buffs). */
  effectiveRange?: number;
  /**
   * Reports the rotating turret node (the model's "Azimuth" part) so the
   * system can swing it toward the target; `null` on unmount or when the model
   * has no turret (relay / load-failure fallback).
   */
  onTurretNode?: (towerId: number, node: Object3D | null) => void;
  /**
   * True while the tower is inside a corrupter's field (the `IsDisabled` tag).
   * A disabled tower neither fires nor tracks; the view dims the body and
   * renders the blue discharge FX around it.
   */
  disabled?: boolean;
};

export const Tower: FC<TowerProps> = memo(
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
    // Optional: scenes without a game session (the static testing-level
    // showcase) have no combat system to gate, so the deploy mark is skipped.
    const sessionRuntime = useGameSessionRuntimeOptional();
    const markTowerDeploying = sessionRuntime
      ? sessionRuntime.markTowerDeploying
      : undefined;
    const towerBaseRadius = useGameStore(towerBaseRadiusSelector);
    const towerHeight = useGameStore(towerHeightSelector);
    // The level's statics live on the world's `IsLevel` entity now (the
    // simulation and the view read the same source).
    const { gridSize } = useLevelStatics();
    const tileSize = useGameStore(tileSizeSelector);
    // While the player is placing a tower, the model's overhanging parts (long
    // barrels on basic/laser, the wide aoe base) must not swallow the click
    // aimed at a neighbouring tile, so the tower's click handler is disabled.
    const isPlacing = useGameStore(selectedTowerTypeToPlaceSelector) !== null;
    // The placement drop is skipped under `prefers-reduced-motion` (the tower
    // appears at rest instantly).
    const reducedMotion = useReducedMotion();
    const towerBasePosition: Vector3D = [0, towerBaseRadius, 0];

    const groupRef = useRef<Group>(null);
    // The model's rotating turret node, kept locally for the firing feedback
    // (muzzle-flash parent); the same node is reported to the system, which
    // owns its aim rotation.
    const turretNodeRef = useRef<Object3D | null>(null);
    // The barrel node inside the turret, kept locally for the firing feedback's
    // recoil punch (the barrel dips; the rest of the turret stays put).
    const barrelNodeRef = useRef<Object3D | null>(null);
    // The turret node's yaw just before its model is replaced (a variant
    // change, e.g. the tower entering a corrupter's field), so the rebuilt
    // model can restore the pose instead of snapping back to the baked yaw.
    const lastTurretYawRef = useRef<number | null>(null);
    // The preview tower follows the cursor and is always inside the view, so a
    // zero margin (no grace band) is safe and keeps it from being culled.
    useFrustumCulling(groupRef, isPreview ? 0 : FRUSTUM_CULLING_MARGIN);

    // The tower's idle-animation registration cleanup (registered once the
    // model loads, unregistered on unmount via the null callback below).
    const idleCleanupRef = useRef<(() => void) | null>(null);
    // The drop group wrapping the model: a freshly placed tower animates this
    // group down from above (the placement drop) before the idle animation and
    // frustum culling see a clean rest pose. The callback ref also stashes the
    // group in state so the drop FX (which needs the live instance) can mount
    // once it exists.
    const dropGroupInstanceRef = useRef<Group | null>(null);
    const [dropGroup, setDropGroup] = useState<Group | null>(null);
    const onDropGroupRef = useCallback((group: Group | null) => {
      dropGroupInstanceRef.current = group;
      setDropGroup(group);
    }, []);
    // The placement drop plays once, on mount of a real (non-preview) tower
    // that is actually deploying (`playPlacementFX` off for scene towers such
    // as the main menu, which appear at rest); `false` when it has settled.
    const [isDropping, setIsDropping] = useState(
      () => !isPreview && tower != null && playPlacementFX !== false
    );

    useLayoutEffect(() => {
      // Pre-position the drop group at the deployed height before the first
      // paint (so the tower appears already in the air, not popping up from
      // rest). Under reduced motion there is no drop, so it stays at rest.
      const group = dropGroupInstanceRef.current;
      if (group && !reducedMotion && isDropping) {
        group.position.y = getPlacementDropHeight(towerBaseRadius);
      }
    }, [reducedMotion, isDropping, towerBaseRadius]);

    useEffect(() => {
      // If the tower is unmounted before the drop settles (selling, a scene
      // change), restore the rest pose so no mid-drop transform leaks.
      return () => {
        const group = dropGroupInstanceRef.current;
        if (group) {
          group.position.y = 0;
          group.scale.y = 1;
        }
      };
    }, []);

    // Keep the combat system from firing (or tracking) while the tower is still
    // mid-deploy: it marks the tower deploying on mount and clears it once the
    // drop settles (or immediately if there is no drop to play). A layout
    // effect (not a passive one) so the mark lands during the placement
    // commit, before the next frame's combat tick — a freshly placed tower
    // can never fire on its first frame, still up in the air.
    const towerId = tower?.id;
    useLayoutEffect(() => {
      if (!isDropping || towerId == null || !markTowerDeploying) return;
      markTowerDeploying(towerId, true);
      return () => markTowerDeploying(towerId, false);
    }, [isDropping, towerId, markTowerDeploying]);

    // Report the model's rotating turret node to the system (it swings it
    // toward the target in its per-frame update) and register the tower with
    // the shared idle-animation driver. The preview tower is decorative and
    // never fires, so it registers neither.
    const onModelReady = useCallback(
      (object: Object3D | null) => {
        if (isPreview || !tower) return;
        idleCleanupRef.current?.();
        idleCleanupRef.current = null;
        if (object == null) {
          // Capture the turret's current yaw on replacement so a rebuilt model
          // (e.g. the tower entering a corrupter's field) can restore the pose
          // instead of snapping back to the baked yaw.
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
        // A rebuilt model starts at its baked yaw; if a previous model for
        // this tower was aiming, restore the last yaw so the barrel does not
        // snap sideways when the variant changes (and the sim / idle scan both
        // key off this node's rotation, so the restored pose carries on).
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
      },
      [isPreview, tower, onTurretNode]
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

    if (!tower) return null;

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

    // The body and the top share the tower colour, so the fallback renders
    // them as one baked mesh per tower instead of two (the body's emissive
    // values are applied to the merged material); the base keeps its shared
    // material. The merge is keyed on the body/top dimensions and is
    // re-disposed only when those change.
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
        // The corrupter's field knocks the tower out of action: dim and
        // desaturate the body so the discharge arcs read as its only active
        // part.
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

    // The base is shared across towers; a disabled tower gets its own dimmed
    // copy (the shared material must stay untouched).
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

    // The primitive base + merged body/top. The placement preview is the 3D
    // model itself (a translucent, colour-coded ghost — see TowerModel's
    // "preview" / "invalid" variant); this primitive only survives as the
    // load-failure fallback for the 3D model below.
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
        {/* Contact shadow: grounds the tower on the tile. It lives in the
            footing group (not the drop group) so it stays tile-anchored while
            the placement drop animates the model down from above. */}
        <ContactShadow radius={towerBaseRadius * 1.5} position={[0, 0.02, 0]} />
        {/* The drop group wraps the model (and its firing feedback): a
            freshly placed tower animates this group down from above on
            placement. The selection indicators below stay anchored to the
            tile and do not drop. */}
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
            fallback={towerBody}
            onModelReady={onModelReady}
          />
          {/* Firing feedback (muzzle flash + barrel recoil) is only for placed
              towers: the placement preview never fires. */}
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
        {/* The placement drop: runs once on a freshly placed tower's mount
            (ease-in fall from above + a hard-push impact settle). */}
        {isDropping && dropGroup != null && (
          <TowerPlacementFX
            dropGroup={dropGroup}
            dropHeight={getPlacementDropHeight(towerBaseRadius)}
            onDone={() => setIsDropping(false)}
          />
        )}
        {/* Disabled by the corrupter's field: blue discharge arcs crackle
            from the tower body down to the ground (anchored to the tile, like
            the selection indicators, so they do not ride the placement drop). */}
        {!isPreview && disabled && (
          <TowerDischargeFX baseRadius={towerBaseRadius} height={towerHeight} />
        )}
        {/* Selection indicator: the thin white max-radius stripe, with the
            randomized light wall (strips fading up) rising off the ring. The
            wall sits a touch lower than the ring to avoid z-fighting at the
            base line. */}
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
        {/* Artillery dead zone: the filled disc shows the area the tower
            refuses to shoot at (enemies closer than minRange are out of reach).
            It sits under the outer range ring so the ring's gap to the disc is
            the tower's real firing band. Tinted with the shared "negative"
            (destructive) color so the no-fire zone reads as off-limits. */}
        {isSelected && (tower.minRange ?? 0) > 0.01 && (
          <DeadZoneDisc radius={tower.minRange ?? 0} position={[0, 0.06, 0]} />
        )}
        <GUIDebugInfo entity={tower} offsetY={towerHeight + 0.3} />
      </group>
    );
  }
);

Tower.displayName = "Tower";
