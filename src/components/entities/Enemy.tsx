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
import { reattachGrain } from "../../utils/modelSurfaceGrain";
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

// Shared, never-disposed resources: the body is a unit sphere scaled per
// enemy, the health bar a unit box, and materials are cached per color/tier.
// The previous per-enemy geometry + per-render JSX args allocated new GPU
// buffers on every health change, which at peak waves (183 concurrent
// enemies under fire) was the last significant per-frame cost.
const sharedUnitSphere = new SphereGeometry(1, 12, 12);
const sharedUnitBox = new BoxGeometry(1, 1, 1);
// Health-bar materials are unlit (basic, not standard): the bar is HUD
// chrome floating over the battlefield, so it must stay at full brightness
// from every camera angle — a lit material goes near-black whenever no
// light hits the camera-facing side.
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

// An enemy pops out of the portal over this window: it scales up from the
// portal's mouth and fades in from nothing (ease-out), so the portal reads as
// the source of the enemy rather than a trigger it pops beside. 0.25s is the
// spec's 0.2-0.3s middle.
const SPAWN_IN_DURATION = 0.25;
// A floor on the starting scale so a slow first frame doesn't snap the body
// from full size (the scale-up would otherwise begin from the wrong end).
const SPAWN_IN_MIN_SCALE = 0.03;

// Drives the fade on a per-instance material copy: the body's (baked) materials
// are shared by every enemy of a type, so one enemy fading must not fade its
// siblings. `transparent` is left false while opaque (no depth-sort cost) and
// flips only while actually fading.
const setSpawnInOpacity = (material: Material, opacity: number): void => {
  material.opacity = opacity;
  material.transparent = opacity < 0.999;
  material.depthWrite = !material.transparent;
};

export const Enemy: FC<EnemyProps> = memo(
  ({ entity, debug = false }) => {
    const { getSimulationTime, getTimeScale } = useSimulationClock();
    const reducedMotion = useReducedMotion();

    // Read the cold state once at mount: every field the JSX uses
    // (size, color, upgrades, healPulse, maxHealth) is set at spawn and never
    // mutated afterwards — only health changes over the enemy's lifetime, and
    // that is handled imperatively in useFrame below instead of through a
    // `useTrait` re-render on every hit.
    const [snapshot] = useState(() => entity.get(EnemyState));

    const actions = useActions(effectActions);

    // The level's statics live on the world's `IsLevel` entity now (the
    // simulation and the view read the same source).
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
    // Allocation-free scratch for the facing quaternion (local +x along the
    // stored facing, +y the surface normal — same basis as the path strips).
    const scratchFacingQuat = useRef(new Quaternion());
    const scratchFacingMatrix = useRef(new Matrix4());
    // The health bar is billboarded by hand in the same frame the group
    // rotates (drei's Billboard reads the parent's matrix one frame stale,
    // which shows as a lagging bar during turns).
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
    // The Corrupter's field ring (see JSX below): a fixed world radius, not a
    // body-sized effect. It sits in its own group offset to the feet (the body
    // group is lifted `size/2`) and is counter-scaled against the portal pop-out
    // so the radius-2 boundary is visible at full size from the first frame.
    const auraRef = useRef<Group>(null);
    // The contact-shadow decal's group: counter-scaled against the portal
    // pop-out in useFrame (below) so the decal keeps its world size while the
    // body grows out of the portal, exactly like the corrupter's aura ring.
    const contactShadowRef = useRef<Group>(null);
    const healthBarRef = useRef<Group>(null);
    const fillBarRef = useRef<Mesh>(null);
    // The hit marker: `HitFlash` wraps the body and renders a hidden clone of
    // it re-pointed at the per-enemy `flashMaterial`, so the marker's shape
    // always matches the body (the model clone, or a sphere for a fallback
    // body). `hitMarkerRef` is the current marker node; a hit toggles its
    // `visible` and the decay below drives the shared `flashMaterial` opacity.
    const hitMarkerRef = useRef<Object3D | null>(null);
    const bodyModelRef = useRef<Object3D | null>(null);
    const onEnemyModelReady = useCallback((object: Object3D | null) => {
      // If the model is replaced (e.g. the unified-energy setting flips), the
      // old fade clones are orphaned on the discarded group. Release them and
      // reset the fade refs so the next frame re-clones from the new model —
      // the phase/spawn guards then see `null` and re-register cleanly. The
      // spawn stamp and transform are also reset so an interrupted pop-out
      // resumes from the start on the replacement instead of leaving the enemy
      // stuck at its partial scale and lift.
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
        // Only an *interrupted* pop-out needs its transform reset: a spawn that
        // already settled keeps its completed stamp and rest pose, so restarting
        // it would replay the pop on a walking enemy.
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
    // The path-swap effect is mounted only while the PathSwap trait is present
    // (a wind-up in flight, or the arrival burst still playing after a cross),
    // mirroring the isSlowed slow-effect mount.
    const [hasPathSwap, setHasPathSwap] = useState(false);
    const hasPathSwapRef = useRef(false);
    // The speed-ramp effect is mounted only while the SpeedRamp trait is
    // present, mirroring the path-swap mount above.
    const [hasSpeedRamp, setHasSpeedRamp] = useState(false);
    const hasSpeedRampRef = useRef(false);
    const prevHealthRef = useRef(snapshot?.health ?? 0);
    const hitFlashRef = useRef(0);
    // The portal pop-out (see `useFrame` below): the sim-time the pop started
    // (`-1` = not started), and whether the fade is in flight.
    const spawnInStartRef = useRef(-1);
    const spawnInFadingRef = useRef(false);
    // Extra lift along the surface normal while the pop-out runs. The group is
    // scaled from the feet, so at scale `s` the body center sits `s*size/2`
    // above the feet. The portal center is at `pathY + 0.5` while the body
    // center rests at `pathY + size`. A lift of `(1-s)*(0.5 - size/2)` puts the
    // point-sized enemy exactly at the portal center at `s→0` and is 0 at `s=1`,
    // so the enemy materializes at the portal and eases to its walking rest as
    // it grows (regular enemies sink down to rest, bosses rise up to it) — a
    // clean "teleport out of the portal" with no snap when it settles.
    const spawnInLiftRef = useRef(0);
    // The body's per-instance material copies (cloned from the baked, shared
    // ones for the fade), one entry per body mesh: the mesh that holds the
    // clone, the shared original to restore on settle, and the clone itself.
    const spawnInMaterialRefs = useRef<
      { object: Object3D; original: Material; clone: Material }[] | null
    >(null);
    // True when the enemy emerged from a portal (path progress near 0 at spawn).
    // Set in the spawn-effect effect below. Splitter children spawn mid-path, so
    // they carry no pop-out (they render at rest, fully opaque).
    const spawnFromPortalRef = useRef(true);

    // The Phantom's phase-fade material copies: the body's (baked) materials
    // are shared by every enemy of a type, so a phased Phantom fading must not
    // fade its siblings — the clone-once/restore-on-settle pattern the spawn
    // pop-out uses. `phaseFadingRef` stays true while the body carries its
    // per-instance copies, so the unmount cleanup knows to restore + dispose
    // (the koota entity is gone by then, so the trait can't be read).
    const phaseMaterialRefs = useRef<
      { object: Object3D; original: Material; clone: Material }[] | null
    >(null);
    const phaseFadingRef = useRef(false);
    // Per-enemy material for the hit-flash overlay: the body itself shares a
    // cached material per color, so a flash must live on its own mesh to avoid
    // lighting every same-colored enemy at once. Emissive is kept dim so the
    // flash reads as a white highlight instead of a hot white blob — with the
    // bloom pass on, a full-intensity white emissive blows out and over-glow.
    // The peak opacity is the per-enemy `hitFlash.peakOpacity` override (the
    // decay curve is unchanged); absent = the shared default.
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

    // The portal pop-out's per-instance material copies are not shared (unlike
    // the body's baked materials), so dispose them with the enemy.
    useEffect(
      () => () => {
        spawnInMaterialRefs.current?.forEach(({ clone }) => clone.dispose());
      },
      []
    );

    // The phase-fade copies are the same: if the enemy unmounts mid-phase the
    // per-instance clones must go back to the shared originals and be disposed
    // (the koota entity is already gone, so the restore can't be driven by the
    // trait anymore).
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
      // A portal spawn: the enemy is still at the portal (progress near 0).
      // Splitter children spawn mid-path, so they carry no pop-out and render
      // at rest, fully opaque.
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
      // The group starts exactly at the target orientation — the smooth
      // slerp in useFrame is only needed once the facing changes.
      meshRef.current.quaternion.copy(footing.quaternion);
      if (healthBarRef.current) {
        healthBarRef.current.quaternion.identity();
      }
    }, [entity, applySphereFooting]);

    useFrame((state, delta) => {
      const live = entity.get(EnemyState);
      const pos = entity.get(Position);
      if (!live || !pos) return;

      // Mount the path-swap wind-up/arrival visual only while the trait is
      // present (a telegraph in flight, or the arrival burst still playing).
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

      // Portal pop-out (see the constants above): a portal-born enemy scales
      // up from the portal's mouth and fades in over `SPAWN_IN_DURATION`
      // (ease-out), driven off a sim-time stamp so it freezes on pause. The
      // scale is on the whole enemy group and the fade on a per-instance
      // material copy of the body (the baked materials are shared by every
      // enemy of a type, so one fading must not fade its siblings). Splitter
      // children spawn mid-path and carry no pop-out — they render at rest.
      const isSpawningIn =
        spawnFromPortalRef.current &&
        (spawnInStartRef.current < 0 || spawnInFadingRef.current);
      if (isSpawningIn) {
        if (reducedMotion) {
          // Reduced motion: no pop. Settle immediately — restore the shared
          // materials (disposing the fade clones), reset the scale, and mark
          // the animation complete so a later preference change can't start or
          // resume it on an already-walking enemy (which would drop it back to
          // the tiny, invisible start).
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
          // Clone the body's baked materials once, on the first frame the body
          // exists, so the fade runs on per-instance copies. The hit-flash
          // marker's material (a per-enemy instance) stays shared so the enemy's
          // flash still works.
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
              // three.js's clone() drops the grain shader; re-attach it so the
              // weathered look stays continuous through the spawn fade.
              if (clone instanceof MeshStandardMaterial) reattachGrain(clone);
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
          // Ease-out: fast start, slow finish (matches the portal's own reveal).
          const eased = 1 - (1 - progress) ** 3;
          const scale = Math.max(SPAWN_IN_MIN_SCALE, eased);
          meshRef.current.scale.setScalar(scale);
          // Pin the body center to the portal center for the duration of the
          // pop (see `spawnInLiftRef` above); the movement block below applies
          // it to the group position.
          spawnInLiftRef.current = (1 - scale) * (0.5 - size / 2);
          // Multiply by the material's authored opacity so a translucent part
          // (the Phantom's 0.10 phase shell) fades to its own rest opacity
          // instead of ending near-opaque and snapping back on settle; opaque
          // materials (opacity 1) are unaffected.
          for (const { clone, original } of spawnInMaterialRefs.current!) {
            setSpawnInOpacity(clone, eased * original.opacity);
          }
          if (progress >= 1) {
            // Settle: full scale, and restore the shared baked materials so the
            // body stops carrying per-instance copies (and transparency) for the
            // rest of its life.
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
          // A portal pop-out whose body isn't mounted yet: hold the rest pose
          // (the pop starts on the first frame the body exists).
          meshRef.current.scale.setScalar(1);
        }
      }

      // The Corrupter's field ring must stay at its fixed world radius during
      // the portal pop-out: the ring group inherits `meshRef`'s 0.03 → 1 scale,
      // so counter-scale it back (at rest the counter is 1). This keeps the
      // visible radius-2.5 boundary in sync with `corrupterAuraSystem` from the
      // first frame.
      if (auraRef.current && meshRef.current) {
        const bodyScale = meshRef.current.scale.x;
        auraRef.current.scale.setScalar(1 / bodyScale);
      }

      // The contact-shadow decal shares the pop-out's counter-scale: it sits
      // in the group's frame (which scales 0.03 → 1 during the pop), so it is
      // scaled back by the same factor to keep its world size while the body
      // grows out of the portal. The group's own Y position is also compensated
      // for the parent scale and the spawn lift, so the decal stays on the
      // receiving surface (the path / tile) instead of floating through the air
      // while the body grows.
      if (contactShadowRef.current && meshRef.current) {
        const bodyScale = meshRef.current.scale.x;
        contactShadowRef.current.scale.setScalar(1 / bodyScale);
        contactShadowRef.current.position.y =
          (-size / 2 + pathYOffset + 0.02 - spawnInLiftRef.current) /
          bodyScale;
      }

      // The Phantom's phase fade: while `isPhased` (toggled by the PhaseSystem)
      // the body fades to a translucent ghost, solid it fades back to full
      // opacity. Same clone-once/restore-on-settle pattern as the spawn pop-out
      // (the baked materials are shared by every enemy of a type, so the fade
      // rides on per-instance copies). It composes with the pop-out: both use
      // the same `setSpawnInOpacity` semantics and, while the pop runs, the pop
      // writes the clones last (it owns them until it settles).
      if (snapshot?.phase && bodyModelRef.current) {
        const phased = entity.get(EnemyPhase)?.isPhased === true;
        if (phased && !phaseFadingRef.current && !spawnInMaterialRefs.current) {
          // Clone the body's baked materials once, on the first frame the body
          // exists while phased, so the fade runs on per-instance copies. The
          // hit-flash marker's material (a per-enemy instance) stays shared so
          // the enemy's flash still works.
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
            // three.js's clone() drops the grain shader; re-attach it so the
            // weathered look stays continuous through the phase fade.
            if (clone instanceof MeshStandardMaterial) reattachGrain(clone);
            mesh.material = clone;
            entries.push({ object, original, clone });
          });
          phaseMaterialRefs.current = entries;
          phaseFadingRef.current = true;
        }
        if (phaseFadingRef.current && phaseMaterialRefs.current) {
          // Eased opacity toward the phased target (frame-rate-independent,
          // scaled by the time scale so the fade slows into stillness with the
          // world); the per-enemy cycle offset comes from the sim-time stamp.
          // Materials that author their own phase alphas (the Phantom's
          // translucent phase shell, via the GLTF material extras
          // `lc_idle_alpha` / `lc_phase_alpha`, which GLTFLoader copies to
          // `userData`) fade between those instead of the body's 1.0 → 0.45,
          // so the shell never passes through an opaque state.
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
            // The status lights author their own emissive per state (amber
            // vulnerable / cyan phased, GLTF material extras
            // `lc_vulnerable_emissive` / `lc_phase_emissive`): point the
            // clone's emissive at the current state so the light reads as a
            // phase indicator (the shared original stays untouched).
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
            // Settle: restore the shared baked materials so the body stops
            // carrying per-instance copies (and transparency) while solid.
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

      // Dead splitter in its pre-burst window: the ECS holds the entity back
      // for the squash-stretch anticipation before the split and the burst,
      // so drive the body scale here instead of mirroring motion.
      if (live.health <= 0) {
        // A dead enemy never reaches the flash decay below — clear any
        // in-flight flash from the killing blow so the marker doesn't linger
        // through a squash-stretch anticipation, and hide the empty health
        // bar so it doesn't hover over the wind-up. The squash itself is
        // driven by the `EnemyLocomotion` wrapper from the entity's
        // locomotion trait.
        if (hitFlashRef.current > 0) {
          hitFlashRef.current = 0;
          flashMaterial.opacity = 0;
          if (hitMarkerRef.current) hitMarkerRef.current.visible = false;
        }
        if (healthBarRef.current) healthBarRef.current.visible = false;
        return;
      }

      // The movement system already advanced the position and facing; this
      // frame just mirrors both onto the mesh (allocation-free via scratch
      // vectors). The group's local +x axis points along the path.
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
        // While the pop-out runs, shift the group along the surface normal so
        // it materializes at the portal center and settles to its rest height
        // as it grows (`applySphereFooting` left the normal in `scratchNormal`).
        // The lift is positive for regular enemies (they sink down to the
        // ground) and negative for bosses (they rise up from the portal).
        if (spawnInLiftRef.current !== 0) {
          meshRef.current.position.addScaledVector(
            scratchNormal.current,
            spawnInLiftRef.current
          );
        }
        // Smooth the rotation toward the new facing so corner turns read as
        // a gradual turn instead of an instant snap (the same ease the old
        // UpgradeEffect travel-direction smoothing gave).
        meshRef.current.quaternion.slerpQuaternions(
          meshRef.current.quaternion,
          footing.quaternion,
          Math.min(1, delta * getTimeScale() * 8)
        );

        // Billboard the health bar against the camera in this same frame,
        // so it never lags the group's rotation by a frame (drei's Billboard
        // reads the parent's world quaternion one frame stale).
        const bar = healthBarRef.current;
        if (bar) {
          // Face the bar on the camera: barWorldQ must equal cameraWorldQ, and
          // barWorldQ = groupWorldQ * barLocalQ, so barLocalQ =
          // groupWorldQ^-1 * cameraWorldQ. We derive it from the group's
          // quaternion (already slerped this frame) rather than the bar's own
          // world quaternion, which would fold the bar's previous rotation back
          // in and never converge — that caused the per-frame jitter.
          state.camera.getWorldQuaternion(scratchCameraQuat.current);
          meshRef.current.getWorldQuaternion(scratchBillboardQuat.current);
          getBillboardLocalQuaternion(
            scratchBillboardQuat.current,
            scratchCameraQuat.current,
            bar.quaternion
          );
        }
      }

      // Emissive hit-flash: a drop in health bumps a decaying flash shown by
      // the body's own model-shaped marker (a slightly larger copy of the body
      // re-pointed at the per-enemy flash material), so the marker's shape
      // always matches the model.
      if (live.health < prevHealthRef.current - 1e-6) {
        hitFlashRef.current = Math.min(
          1,
          hitFlashRef.current + 0.7 + (prevHealthRef.current - live.health) / 25
        );
      }
      prevHealthRef.current = live.health;

      // The marker shares flashMaterial, so the opacity is driven once and
      // the current marker's visibility is toggled (only one marker is live at
      // a time, whichever body HitFlash is currently rendering).
      if (hitFlashRef.current > 0.004) {
        // Peak opacity kept below full so the flash never reads as a solid
        // white block (and, with bloom, never over-glow).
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

      // Imperative health bar: scale the shared unit box instead of
      // re-rendering JSX with new geometry args on every hit.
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

      // The enemy carries the EnemySlow trait only while a slow is in effect
      // (the ApplySlowSystem adds/removes it), so absence means full speed.
      const slow = entity.get(EnemySlow);
      const currentlySlowed =
        !!slow && slow.until > adjustedTime && slow.multiplier < 1;
      if (isSlowedRef.current !== currentlySlowed) {
        isSlowedRef.current = currentlySlowed;
        setIsSlowed(currentlySlowed);
      }

      // While a path-swap telegraph is in flight, blink the body: toggle
      // visibility on the simulation clock (~2 Hz over the 1 s wind-up) so the
      // boss visibly "charges up" before the cross. Full visibility is
      // restored the moment the wind-up ends (the cross) or the trait is gone.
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
        {/* Contact shadow: grounds the enemy on the surface. It sits in the
            group's own frame (the group origin is the body center, lifted
            `size/2` above the feet), offset down to the feet and counter-
            scaled against the portal pop-out so the decal keeps its world
            size while the body grows out of the portal. The offset clears the
            path strip's rendered top (the path sits `pathYOffset` above the
            waypoint with a 0.02-tall slab, so its top is `pathYOffset + 0.01`),
            plus a small clearance, so the decal reads on the path instead of
            being hidden under it. */}
        <group
          ref={contactShadowRef}
          position={[0, -size / 2 + pathYOffset + 0.02, 0]}
        >
          <ContactShadow radius={size * 0.85} position={[0, 0.02, 0]} />
        </group>
        {/* Upgrade indicators: one glyph per pick (1 pick = 1 glyph) */}
        {(snapshot.upgradeStacks?.length ?? 0) > 0 && (
          <UpgradeEffect
            enemySize={size}
            upgradeStacks={snapshot.upgradeStacks!}
          />
        )}

        {/* Corrupter's EM field: a ground-level ring with a running current
            around it (the sim disables towers inside the radius; the ring is
            the visible boundary of that field). It sits in its own group
            offset down to the feet (the body group is lifted `size/2`) and is
            counter-scaled against the portal pop-out (see `useFrame`) so its
            world radius stays fixed at `corrupterAura.radius`. */}
        {snapshot.corrupterAura && (
          <group ref={auraRef} position={[0, -size / 2, 0]}>
            <CorrupterAuraRing
              radius={snapshot.corrupterAura.radius}
              color={snapshot.color}
            />
          </group>
        )}

        {/* Slow effect indicator */}
        {isSlowed && <SlowEffect enemySize={size} />}

        {/* Path-swap wind-up / arrival visual (mounted while the trait is
            present: a telegraph in flight, or the arrival burst still playing).
            The body blinks in sync with the wind-up (see useFrame below). */}
        {hasPathSwap && (
          <PathSwapEffect entity={entity} enemySize={size} />
        )}

        {/* Speed-ramp visual (mounted while the trait is present: the enemy
            fires a ring burst + speed streaks on each permanent speed-up). */}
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

        {/* Enemy body: the 3D model of the enemy's type (every enemy type has
            one). The colored sphere doubles as the model's placeholder while
            its GLB loads, so a load race degrades to the old look instead of
            hiding the enemy. The body is wrapped in HitFlash, which provides
            the hit marker — a hidden clone of the body's own shape re-pointed
            at the per-enemy flash material — so the marker is automatically
            model-shaped (the Wraith gets a Wraith-shaped one) with no
            per-model support. EnemyLocomotion animates the whole body (model
            or fallback alike) from the entity's locomotion trait. */}
        <group position={[0, size / 2, 0]}>
          <EnemyLocomotion entity={entity} modelRef={bodyModelRef}>
            {/* The Phantom's phase telegraph (glow shell breathing while
                phased, fading out while solid). Inside the locomotion group
                so the shell bobs with the body. */}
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

        {/* Health bar - faces the camera, billboarded by hand in useFrame so
            it never lags the group's rotation by a frame */}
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

        {/* Debug info */}
        {/* GUIDebugInfo enumerates a plain record; koota's Entity is a
            branded object, so expose it as one for display. */}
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
