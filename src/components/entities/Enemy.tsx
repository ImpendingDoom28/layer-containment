import {
  FC,
  useRef,
  useEffect,
  useLayoutEffect,
  useState,
  useMemo,
  memo,
  useCallback,
} from "react";
import { useFrame } from "@react-three/fiber";
import {
  BoxGeometry,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
  type Group,
  type Mesh,
  type Object3D,
  type Material,
} from "three";
import type { Entity } from "koota";
import { useActions } from "koota/react";

import { effectActions } from "../../core/ecs/actions/effectActions";
import { getPositionAlongMultiplePaths } from "../../utils/pathUtils";
import { getCssColorValue } from "../ui/lib/cssUtils";
import { GUIDebugInfo } from "../gui/GUIDebugInfo";
import { useLevelStatics } from "../../core/hooks/useLevelStatics";
import {
  pathYOffsetSelector,
  tileSizeSelector,
  useGameStore,
} from "../../core/stores/useGameStore";
import {
  flatFieldToSphereSurface,
  getBillboardLocalQuaternion,
  getFacingQuaternionOnSphere,
  getPlanetRadius,
  getSurfaceQuaternion,
} from "../../utils/planetSurfaceMapping";
import { useFrustumCulling } from "../../core/hooks/useFrustumCulling";
import { EnemyMotion, EnemyState } from "../../core/ecs/traits/enemy";
import { EnemyPhase } from "../../core/ecs/traits/phase";
import { FacingDirection } from "../../core/ecs/traits/facing";
import { EnemySlow } from "../../core/ecs/traits/slow";
import { Position } from "../../core/ecs/traits/position";
import { PathSwap } from "../../core/ecs/traits/pathSwap";
import { SpeedRamp } from "../../core/ecs/traits/speedRamp";
import { useSimulationClock } from "../../core/contexts/SimulationClockContext";
import { useReducedMotion } from "../../core/hooks/useReducedMotion";
import { CorrupterAuraRing } from "./effects/CorrupterAuraRing";
import { ContactShadow } from "./effects/ContactShadow";
import { HitFlash } from "./effects/HitFlash";
import { PhaseGlow } from "./effects/PhaseGlow";
import { MedicHealBurstEffect } from "./effects/MedicHealBurstEffect";
import { PathSwapEffect } from "./effects/PathSwapEffect";
import { SpeedRampFX } from "./effects/SpeedRampFX";
import { SlowEffect } from "./effects/SlowEffect";
import { UpgradeEffect } from "./effects/UpgradeEffect";
import { EnemyLocomotion } from "./EnemyLocomotion";
import { EnemyModel } from "./EnemyModel";

type EnemyProps = {
  entity: Entity;
  debug?: boolean;
};

// Shared, never-disposed resources: unit-sphere body + unit-box health bar,
// materials cached per color/tier. Per-enemy geometry allocated GPU buffers on
// every health change (peak waves: 183 concurrent enemies) — the last per-frame cost.
const sharedUnitSphere = new SphereGeometry(1, 12, 12);
const sharedUnitBox = new BoxGeometry(1, 1, 1);
// Unlit (basic, not standard): the bar is HUD chrome and must stay at full
// brightness from every camera angle — a lit one goes near-black.
const sharedBlackBarMaterial = new MeshBasicMaterial({
  color: getCssColorValue("scene-black"),
});

const enemyBodyMaterialCache = new Map<string, MeshStandardMaterial>();
const getEnemyBodyMaterial = (color: string): MeshStandardMaterial => {
  let material = enemyBodyMaterialCache.get(color);
  if (!material) {
    material = new MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.2,
    });
    enemyBodyMaterialCache.set(color, material);
  }
  return material;
};

const healthTierMaterials = {
  high: new MeshBasicMaterial({ color: getCssColorValue("scene-hp-high") }),
  medium: new MeshBasicMaterial({
    color: getCssColorValue("scene-hp-medium"),
  }),
  low: new MeshBasicMaterial({ color: getCssColorValue("scene-hp-low") }),
} as const;

const HEALTH_TIER_ORDER = ["low", "medium", "high"] as const;
type HealthTier = (typeof HEALTH_TIER_ORDER)[number];

const getHealthTier = (percent: number): HealthTier =>
  percent > 0.5 ? "high" : percent > 0.25 ? "medium" : "low";

// Portal pop-out window in seconds; 0.25 is the spec's 0.2-0.3 middle.
const SPAWN_IN_DURATION = 0.25;
// Floor so a slow first frame doesn't snap the body from full size.
const SPAWN_IN_MIN_SCALE = 0.03;

// Fades on a per-instance material copy (baked materials are shared per enemy
// type); `transparent` stays false while opaque to skip the depth-sort cost.
const setSpawnInOpacity = (material: Material, opacity: number): void => {
  material.opacity = opacity;
  material.transparent = opacity < 0.999;
  material.depthWrite = !material.transparent;
};

export const Enemy: FC<EnemyProps> = memo(
  ({ entity, debug = false }) => {
    const { getSimulationTime, getTimeScale } = useSimulationClock();
    const reducedMotion = useReducedMotion();

    // Cold state read once at mount: every JSX field is set at spawn and never
    // mutated; only health changes, handled imperatively in useFrame to avoid a
    // `useTrait` re-render on every hit.
    const [snapshot] = useState(() => entity.get(EnemyState));

    const actions = useActions(effectActions);

    const { gridSize, pathWaypoints } = useLevelStatics();
    const tileSize = useGameStore(tileSizeSelector);
    const pathYOffset = useGameStore(pathYOffsetSelector);
    const radius = useMemo(
      () => getPlanetRadius(gridSize, tileSize),
      [gridSize, tileSize]
    );

    const scratchSurface = useRef(new Vector3());
    const scratchNormal = useRef(new Vector3());
    const scratchGroupPos = useRef(new Vector3());
    const scratchQuat = useRef(new Quaternion());
    // Scratch facing quaternion: local +x along the stored facing, +y the surface normal.
    const scratchFacingQuat = useRef(new Quaternion());
    const scratchFacingMatrix = useRef(new Matrix4());
    // Billboarded by hand each frame: drei's Billboard reads the parent matrix one frame stale.
    const scratchCameraQuat = useRef(new Quaternion());
    const scratchBillboardQuat = useRef(new Quaternion());

    const applySphereFooting = useCallback(
      (
        worldX: number,
        worldZ: number,
        pathY: number,
        halfHeight: number,
        facing?: { x: number; z: number }
      ) => {
        flatFieldToSphereSurface(
          worldX,
          worldZ,
          radius,
          scratchSurface.current,
          scratchNormal.current
        );
        scratchGroupPos.current
          .copy(scratchSurface.current)
          .addScaledVector(scratchNormal.current, pathY + halfHeight);
        getSurfaceQuaternion(scratchNormal.current, scratchQuat.current);
        if (facing) {
          getFacingQuaternionOnSphere(
            facing.x,
            facing.z,
            scratchNormal.current,
            scratchFacingMatrix.current,
            scratchFacingQuat.current
          );
        }
        return {
          position: scratchGroupPos.current,
          quaternion: facing ? scratchFacingQuat.current : scratchQuat.current,
        };
      },
      [radius]
    );

    const meshRef = useRef<Group>(null);
    useFrustumCulling(meshRef);
    // Corrupter's field ring: fixed world radius, counter-scaled against the pop-out.
    const auraRef = useRef<Group>(null);
    // Counter-scaled against the pop-out so the decal keeps its world size.
    const contactShadowRef = useRef<Group>(null);
    const healthBarRef = useRef<Group>(null);
    const fillBarRef = useRef<Mesh>(null);
    // `HitFlash` renders a hidden clone of the body re-pointed at `flashMaterial`,
    // so the marker's shape always matches the body; a hit toggles `visible`.
    const hitMarkerRef = useRef<Object3D | null>(null);
    const bodyModelRef = useRef<Object3D | null>(null);
    const onEnemyModelReady = useCallback((object: Object3D | null) => {
      // On model replacement the old fade clones are orphaned: release them and
      // reset the fade refs/stamps so the next frame re-clones from the new model
      // and an interrupted pop-out resumes from the start.
      if (object == null && bodyModelRef.current != null) {
        if (spawnInMaterialRefs.current) {
          for (const { clone } of spawnInMaterialRefs.current) clone.dispose();
          spawnInMaterialRefs.current = null;
        }
        if (phaseMaterialRefs.current) {
          for (const { clone } of phaseMaterialRefs.current) clone.dispose();
          phaseMaterialRefs.current = null;
        }
        phaseFadingRef.current = false;
        // Only an *interrupted* pop-out resets: a settled spawn keeps its stamp.
        if (spawnInFadingRef.current) {
          spawnInStartRef.current = -1;
          spawnInLiftRef.current = 0;
          if (meshRef.current) meshRef.current.scale.setScalar(1);
        }
        spawnInFadingRef.current = false;
      }
      bodyModelRef.current = object;
    }, []);
    const healthTierRef = useRef<HealthTier>("high");
    const hasTriggeredSpawnEffect = useRef(false);
    const [isSlowed, setIsSlowed] = useState(false);
    const isSlowedRef = useRef(false);
    // Mounted only while the trait is present (wind-up in flight or arrival burst).
    const [hasPathSwap, setHasPathSwap] = useState(false);
    const hasPathSwapRef = useRef(false);
    const [hasSpeedRamp, setHasSpeedRamp] = useState(false);
    const hasSpeedRampRef = useRef(false);
    const prevHealthRef = useRef(snapshot?.health ?? 0);
    const hitFlashRef = useRef(0);
    // Sim-time the pop started (`-1` = not started).
    const spawnInStartRef = useRef(-1);
    const spawnInFadingRef = useRef(false);
    // Extra lift along the surface normal during the pop-out: the group scales from
    // the feet, so `(1-s)*(0.5 - size/2)` puts the point-sized enemy exactly at the
    // portal center at `s→0` and 0 at `s=1`, easing to its walking rest as it grows
    // (regular enemies sink down, bosses rise up) with no snap on settle.
    const spawnInLiftRef = useRef(0);
    // Per-instance material copies for the fade: holder mesh, shared original to restore, clone.
    const spawnInMaterialRefs = useRef<
      { object: Object3D; original: Material; clone: Material }[] | null
    >(null);
    // True when the enemy emerged at a portal; splitter children spawn mid-path (no pop-out).
    const spawnFromPortalRef = useRef(true);

    // Phantom phase-fade copies — same clone-once/restore-on-settle pattern as the
    // spawn pop-out. `phaseFadingRef` stays true while the body carries the copies,
    // so unmount cleanup knows to restore + dispose (the koota entity is gone by then).
    const phaseMaterialRefs = useRef<
      { object: Object3D; original: Material; clone: Material }[] | null
    >(null);
    const phaseFadingRef = useRef(false);
    // Per-enemy flash material: the body shares one per color, so the flash must live
    // on its own mesh. Dim emissive keeps it a white highlight rather than a blown-out
    // blob under bloom. Peak opacity is the per-enemy `hitFlash.peakOpacity` override.
    const flashPeakOpacity = snapshot?.hitFlash?.peakOpacity ?? 0.65;
    const flashMaterial = useMemo(
      () =>
        new MeshStandardMaterial({
          color: getCssColorValue("scene-white"),
          emissive: getCssColorValue("scene-white"),
          emissiveIntensity: 0.35,
          transparent: true,
          opacity: 0,
          depthWrite: false,
        }),
      []
    );
    useEffect(() => () => flashMaterial.dispose(), [flashMaterial]);

    // Dispose the pop-out's per-instance material copies with the enemy.
    useEffect(
      () => () => {
        spawnInMaterialRefs.current?.forEach(({ clone }) => clone.dispose());
      },
      []
    );

    // Same for the phase copies: restore + dispose if the enemy unmounts mid-phase.
    useEffect(
      () => () => {
        if (phaseFadingRef.current && phaseMaterialRefs.current) {
          for (const entry of phaseMaterialRefs.current) {
            (entry.object as unknown as { material: Material }).material =
              entry.original;
            entry.clone.dispose();
          }
        }
      },
      []
    );

    const size = snapshot?.size ?? 0;

    useEffect(() => {
      if (!snapshot) return;

      const motionData = entity.get(EnemyMotion);
      const atPortal = !!motionData && motionData.pathProgress < 0.01;
      spawnFromPortalRef.current = atPortal;
      if (atPortal && !hasTriggeredSpawnEffect.current) {
        const spawnPosition = getPositionAlongMultiplePaths(
          pathWaypoints,
          snapshot.pathIndex,
          0
        );
        flatFieldToSphereSurface(
          spawnPosition.x,
          spawnPosition.z,
          radius,
          scratchSurface.current,
          scratchNormal.current
        );
        scratchGroupPos.current
          .copy(scratchSurface.current)
          .addScaledVector(scratchNormal.current, spawnPosition.y + 0.1);
        actions.requestSpawnEffect(
          [
            scratchGroupPos.current.x,
            scratchGroupPos.current.y,
            scratchGroupPos.current.z,
          ],
          snapshot.color,
          "spawn"
        );
        hasTriggeredSpawnEffect.current = true;
      }
    }, [snapshot, entity, actions, pathWaypoints, radius]);

    useLayoutEffect(() => {
      const live = entity.get(EnemyState);
      const pos = entity.get(Position);
      if (!meshRef.current || !live || !pos || live.health <= 0) return;
      const facing = entity.get(FacingDirection);
      const footing = applySphereFooting(
        pos.x,
        pos.z,
        pos.y,
        live.size / 2,
        facing
      );
      meshRef.current.position.copy(footing.position);
      meshRef.current.quaternion.copy(footing.quaternion);
      if (healthBarRef.current) {
        healthBarRef.current.quaternion.identity();
      }
    }, [entity, applySphereFooting]);

    useFrame((state, delta) => {
      const live = entity.get(EnemyState);
      const pos = entity.get(Position);
      if (!live || !pos) return;

      const swap = entity.get(PathSwap);
      const hasPathSwapNow = !!swap;
      if (hasPathSwapRef.current !== hasPathSwapNow) {
        hasPathSwapRef.current = hasPathSwapNow;
        setHasPathSwap(hasPathSwapNow);
      }

      const speedRamp = entity.get(SpeedRamp);
      const hasSpeedRampNow = !!speedRamp;
      if (hasSpeedRampRef.current !== hasSpeedRampNow) {
        hasSpeedRampRef.current = hasSpeedRampNow;
        setHasSpeedRamp(hasSpeedRampNow);
      }

      // Portal pop-out: sim-time driven so it freezes on pause; the fade rides on
      // per-instance copies since the baked materials are shared per type.
      const isSpawningIn =
        spawnFromPortalRef.current &&
        (spawnInStartRef.current < 0 || spawnInFadingRef.current);
      if (isSpawningIn) {
        if (reducedMotion) {
          // Reduced motion: settle at once, and mark the animation complete so a
          // later preference change can't resume it on a walking enemy.
          spawnInStartRef.current = 1;
          spawnInFadingRef.current = false;
          if (spawnInMaterialRefs.current) {
            for (const entry of spawnInMaterialRefs.current) {
              (entry.object as unknown as { material: Material }).material =
                entry.original;
              entry.clone.dispose();
            }
            spawnInMaterialRefs.current = null;
          }
          spawnInLiftRef.current = 0;
          if (meshRef.current) meshRef.current.scale.setScalar(1);
        } else if (meshRef.current && bodyModelRef.current) {
          // Clone once on the first frame the body exists; the hit-flash material
          // stays shared so the enemy's flash still works.
          if (!spawnInMaterialRefs.current) {
            const entries: {
              object: Object3D;
              original: Material;
              clone: Material;
            }[] = [];
            bodyModelRef.current.traverse((object) => {
              const mesh = object as {
                isMesh?: boolean;
                material?: Material | Material[];
              };
              if (!mesh.isMesh || Array.isArray(mesh.material)) return;
              if (!mesh.material || mesh.material === flashMaterial) return;
              const original = mesh.material;
              const clone = original.clone();
              mesh.material = clone;
              entries.push({ object, original, clone });
            });
            spawnInMaterialRefs.current = entries;
          }
          const time = getSimulationTime(state.clock.elapsedTime);
          if (spawnInStartRef.current < 0) {
            spawnInStartRef.current = time;
            spawnInFadingRef.current = true;
          }
          const progress = Math.min(
            (time - spawnInStartRef.current) / SPAWN_IN_DURATION,
            1
          );
          const eased = 1 - (1 - progress) ** 3;
          const scale = Math.max(SPAWN_IN_MIN_SCALE, eased);
          meshRef.current.scale.setScalar(scale);
          // Applied to the group position by the movement block below.
          spawnInLiftRef.current = (1 - scale) * (0.5 - size / 2);
          // Multiply by the authored opacity so a translucent part fades to its own
          // rest opacity instead of snapping back on settle.
          for (const { clone, original } of spawnInMaterialRefs.current!) {
            setSpawnInOpacity(clone, eased * original.opacity);
          }
          if (progress >= 1) {
            // Settle: restore the shared materials and drop the per-instance copies.
            spawnInFadingRef.current = false;
            spawnInLiftRef.current = 0;
            meshRef.current.scale.setScalar(1);
            for (const entry of spawnInMaterialRefs.current!) {
              (entry.object as unknown as { material: Material }).material =
                entry.original;
              entry.clone.dispose();
            }
            spawnInMaterialRefs.current = null;
          }
        } else if (!spawnInFadingRef.current && meshRef.current) {
          // Body not mounted yet: hold the rest pose.
          meshRef.current.scale.setScalar(1);
        }
      }

      // Counter-scale the ring so its world radius stays fixed during the pop-out.
      if (auraRef.current && meshRef.current) {
        const bodyScale = meshRef.current.scale.x;
        auraRef.current.scale.setScalar(1 / bodyScale);
      }

      // Same counter-scale for the decal; Y is also compensated for the parent
      // scale and spawn lift so it stays on the receiving surface.
      if (contactShadowRef.current && meshRef.current) {
        const bodyScale = meshRef.current.scale.x;
        contactShadowRef.current.scale.setScalar(1 / bodyScale);
        contactShadowRef.current.position.y =
          (-size / 2 + pathYOffset + 0.02 - spawnInLiftRef.current) /
          bodyScale;
      }

      // Phantom phase fade — same clone-once/restore-on-settle pattern as the pop-out.
      // While both run, the pop-out writes the clones last (it owns them until settle).
      if (snapshot?.phase && bodyModelRef.current) {
        const phased = entity.get(EnemyPhase)?.isPhased === true;
        if (phased && !phaseFadingRef.current && !spawnInMaterialRefs.current) {
          // Clone once on the first frame the body exists while phased.
          const entries: {
            object: Object3D;
            original: Material;
            clone: Material;
          }[] = [];
          bodyModelRef.current.traverse((object) => {
            const mesh = object as {
              isMesh?: boolean;
              material?: Material | Material[];
            };
            if (!mesh.isMesh || Array.isArray(mesh.material)) return;
            if (!mesh.material || mesh.material === flashMaterial) return;
            const original = mesh.material;
            const clone = original.clone();
            mesh.material = clone;
            entries.push({ object, original, clone });
          });
          phaseMaterialRefs.current = entries;
          phaseFadingRef.current = true;
        }
        if (phaseFadingRef.current && phaseMaterialRefs.current) {
          // Materials that author their own phase alphas (GLTF extras
          // `lc_idle_alpha` / `lc_phase_alpha` in `userData`) fade between those
          // instead of 1.0 → 0.45, so the shell never passes through an opaque state.
          for (const { clone, original } of phaseMaterialRefs.current) {
            const extras = original.userData;
            const targetOpacity = phased
              ? typeof extras["lc_phase_alpha"] === "number"
                ? extras["lc_phase_alpha"]
                : 0.45
              : typeof extras["lc_idle_alpha"] === "number"
                ? extras["lc_idle_alpha"]
                : 1;
            const current = clone.opacity;
            const next =
              current +
              (targetOpacity - current) *
                Math.min(1, delta * getTimeScale() * 5);
            setSpawnInOpacity(clone, next);
            // GLTF extras `lc_vulnerable_emissive` / `lc_phase_emissive` point the
            // clone's emissive at the current state (shared original untouched).
            const emissiveMaterial = clone as MeshStandardMaterial;
            const phaseColor = extras["lc_phase_emissive"];
            const idleColor = extras["lc_vulnerable_emissive"];
            if (
              emissiveMaterial.emissive &&
              Array.isArray(phaseColor) &&
              Array.isArray(idleColor)
            ) {
              const [r, g, b] = phased ? phaseColor : idleColor;
              emissiveMaterial.emissive.setRGB(
                r as number,
                g as number,
                b as number,
              );
            }
          }
          if (
            !phased &&
            phaseMaterialRefs.current.every(
              (e) =>
                Math.abs(
                  e.clone.opacity -
                    (typeof e.original.userData["lc_idle_alpha"] === "number"
                      ? e.original.userData["lc_idle_alpha"]
                      : 1),
                ) < 0.005,
            )
          ) {
            // Settle: restore the shared materials while solid.
            for (const entry of phaseMaterialRefs.current) {
              (entry.object as unknown as { material: Material }).material =
                entry.original;
              entry.clone.dispose();
            }
            phaseMaterialRefs.current = null;
            phaseFadingRef.current = false;
          }
        }
      }

      // Dead splitter: the ECS holds the entity for the squash-stretch anticipation,
      // so drive the body scale here instead of mirroring motion.
      if (live.health <= 0) {
        // Clear any in-flight flash from the killing blow and hide the empty bar so
        // they don't linger through the anticipation.
        if (hitFlashRef.current > 0) {
          hitFlashRef.current = 0;
          flashMaterial.opacity = 0;
          if (hitMarkerRef.current) hitMarkerRef.current.visible = false;
        }
        if (healthBarRef.current) healthBarRef.current.visible = false;
        return;
      }

      if (meshRef.current) {
        const facing = entity.get(FacingDirection);
        const footing = applySphereFooting(
          pos.x,
          pos.z,
          pos.y,
          live.size / 2,
          facing
        );
        meshRef.current.position.copy(footing.position);
        // `applySphereFooting` left the surface normal in `scratchNormal`.
        if (spawnInLiftRef.current !== 0) {
          meshRef.current.position.addScaledVector(
            scratchNormal.current,
            spawnInLiftRef.current
          );
        }
        meshRef.current.quaternion.slerpQuaternions(
          meshRef.current.quaternion,
          footing.quaternion,
          Math.min(1, delta * getTimeScale() * 8)
        );

        // Billboard the health bar in this same frame so it never lags the group.
        const bar = healthBarRef.current;
        if (bar) {
          // Derive barLocalQ from the group's (already-slerped) quaternion: using the
          // bar's own world quaternion folds its previous rotation back in and never
          // converges — that caused the per-frame jitter.
          state.camera.getWorldQuaternion(scratchCameraQuat.current);
          meshRef.current.getWorldQuaternion(scratchBillboardQuat.current);
          getBillboardLocalQuaternion(
            scratchBillboardQuat.current,
            scratchCameraQuat.current,
            bar.quaternion
          );
        }
      }

      // A drop in health bumps a decaying flash.
      if (live.health < prevHealthRef.current - 1e-6) {
        hitFlashRef.current = Math.min(
          1,
          hitFlashRef.current + 0.7 + (prevHealthRef.current - live.health) / 25
        );
      }
      prevHealthRef.current = live.health;

      if (hitFlashRef.current > 0.004) {
        // Peak below full so the flash never reads as a solid white block.
        flashMaterial.opacity = hitFlashRef.current * flashPeakOpacity;
        if (hitMarkerRef.current) hitMarkerRef.current.visible = true;
        hitFlashRef.current = Math.max(
          0,
          hitFlashRef.current - delta * getTimeScale() * 5
        );
      } else if (hitMarkerRef.current?.visible) {
        flashMaterial.opacity = 0;
        hitMarkerRef.current.visible = false;
      }

      // Imperative health bar: scale the shared unit box instead of re-rendering JSX.
      const fillBar = fillBarRef.current;
      if (fillBar) {
        const percent = Math.max(0, Math.min(1, live.health / live.maxHealth));
        fillBar.scale.set(size * 2 * percent, 0.08, 0.06);
        fillBar.position.set(-size * (1 - percent), 0, 0.01);
        const tier = getHealthTier(percent);
        if (healthTierRef.current !== tier) {
          healthTierRef.current = tier;
          fillBar.material = healthTierMaterials[tier];
        }
      }

      const now = state.clock.elapsedTime;
      const adjustedTime = getSimulationTime(now);

      const slow = entity.get(EnemySlow);
      const currentlySlowed =
        !!slow && slow.until > adjustedTime && slow.multiplier < 1;
      if (isSlowedRef.current !== currentlySlowed) {
        isSlowedRef.current = currentlySlowed;
        setIsSlowed(currentlySlowed);
      }

      // Blink the body (~2 Hz) on the simulation clock while the wind-up is in flight.
      const windingUp =
        !!swap &&
        swap.telegraphReadyAt > 0 &&
        swap.telegraphReadyAt > adjustedTime;
      const bodyVisible =
        !windingUp || Math.sin(adjustedTime * Math.PI * 4) > 0;
      if (bodyModelRef.current) bodyModelRef.current.visible = bodyVisible;
    });

    if (!snapshot) return null;

    return (
      <group ref={meshRef} userData={{ culledEntity: true }}>
        {/* Offset down to the feet, clearing the path strip's rendered top
            (`pathYOffset + 0.01`) so the decal reads on the path. */}
        <group
          ref={contactShadowRef}
          position={[0, -size / 2 + pathYOffset + 0.02, 0]}
        >
          <ContactShadow radius={size * 0.85} position={[0, 0.02, 0]} />
        </group>
        {/* Upgrade indicators: one glyph per pick. */}
        {(snapshot.upgradeStacks?.length ?? 0) > 0 && (
          <UpgradeEffect
            enemySize={size}
            upgradeStacks={snapshot.upgradeStacks!}
          />
        )}

        {/* Corrupter's EM field boundary (the sim disables towers inside it). */}
        {snapshot.corrupterAura && (
          <group ref={auraRef} position={[0, -size / 2, 0]}>
            <CorrupterAuraRing
              radius={snapshot.corrupterAura.radius}
              color={snapshot.color}
            />
          </group>
        )}

        {isSlowed && <SlowEffect enemySize={size} />}

        {/* Path-swap wind-up / arrival visual. */}
        {hasPathSwap && (
          <PathSwapEffect entity={entity} enemySize={size} />
        )}

        {/* Speed-ramp visual. */}
        {hasSpeedRamp && (
          <SpeedRampFX
            entity={entity}
            enemySize={size}
            color={snapshot.color}
          />
        )}

        {snapshot.healPulse && (
          <MedicHealBurstEffect
            entity={entity}
            healPulse={snapshot.healPulse}
            color={snapshot.color}
          />
        )}

        {/* The colored sphere doubles as the placeholder while the GLB loads, so a
            load race degrades instead of hiding the enemy. HitFlash's marker is a
            hidden clone of the body, so it is automatically model-shaped. */}
        <group position={[0, size / 2, 0]}>
          <EnemyLocomotion entity={entity} modelRef={bodyModelRef}>
            {/* Inside the locomotion group so the shell bobs with the body. */}
            {snapshot.phase && (
              <PhaseGlow entity={entity} enemySize={size} color={snapshot.color} />
            )}
            <HitFlash
              markerRef={hitMarkerRef}
              flashMaterial={flashMaterial}
              markerScale={snapshot.hitFlash?.markerScale}
              body={
                <EnemyModel
                  type={snapshot.type}
                  size={size}
                  model={snapshot.model}
                  planetRadius={radius}
                  onModelReady={onEnemyModelReady}
                  fallback={
                    <mesh
                      castShadow
                      receiveShadow
                      scale={[size, size, size]}
                      geometry={sharedUnitSphere}
                      material={getEnemyBodyMaterial(snapshot.color)}
                    />
                  }
                />
              }
            />
          </EnemyLocomotion>
        </group>

        {/* Health bar — billboarded by hand in useFrame. */}
        <group ref={healthBarRef} position={[0, size + 0.3, 0]}>
          <mesh
            position={[0, 0, 0]}
            geometry={sharedUnitBox}
            material={sharedBlackBarMaterial}
            scale={[size * 2, 0.1, 0.05]}
          />
          <mesh
            ref={fillBarRef}
            geometry={sharedUnitBox}
            material={healthTierMaterials.high}
            scale={[size * 2, 0.08, 0.06]}
            position={[0, 0, 0.01]}
          />
        </group>

        {/* koota's Entity is branded; exposed as a plain record for GUIDebugInfo. */}
        {debug && (
          <GUIDebugInfo
            entity={entity as unknown as Record<string, unknown>}
            offsetY={size + 0.7}
          />
        )}
      </group>
    );
  }
);

Enemy.displayName = "Enemy";
