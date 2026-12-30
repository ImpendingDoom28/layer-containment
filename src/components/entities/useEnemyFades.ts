import { useRef, type RefObject, useEffect, useCallback } from "react";
import {
  MeshStandardMaterial,
  type Group,
  type Object3D,
  type Material,
} from "three";
import type { Entity } from "koota";

import { EnemyPhase } from "../../core/ecs/traits/phase";
import { useReducedMotion } from "../../core/hooks/useReducedMotion";
import type { EnemyStateData } from "../../core/ecs/traits/enemy";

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

export const cloneForFade = (body: Object3D, flashMaterial: Material) => {
  const entries: {
    object: Object3D;
    original: Material;
    clone: Material;
  }[] = [];
  body.traverse((object) => {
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
  return entries;
};
export const useEnemyFades = (
  entity: Entity,
  snapshot: EnemyStateData | undefined,
  meshRef: RefObject<Group | null>,
  flashMaterial: Material
) => {
  const reducedMotion = useReducedMotion();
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
  const bodyModelRef = useRef<Object3D | null>(null);
  const onEnemyModelReady = useCallback(
    (object: Object3D | null) => {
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
    },
    [meshRef]
  );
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

  const updateSpawn = (time: number) => {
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
          spawnInMaterialRefs.current = cloneForFade(
            bodyModelRef.current,
            flashMaterial
          );
        }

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
  };
  const updatePhase = (scaledDelta: number) => {
    // Phantom phase fade — same clone-once/restore-on-settle pattern as the pop-out.
    // While both run, the pop-out writes the clones last (it owns them until settle).
    if (snapshot?.phase && bodyModelRef.current) {
      const phased = entity.get(EnemyPhase)?.isPhased === true;
      if (phased && !phaseFadingRef.current && !spawnInMaterialRefs.current) {
        // Clone once on the first frame the body exists while phased.
        phaseMaterialRefs.current = cloneForFade(
          bodyModelRef.current,
          flashMaterial
        );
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
            current + (targetOpacity - current) * Math.min(1, scaledDelta * 5);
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
              b as number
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
                    : 1)
              ) < 0.005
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
  };
  return {
    spawnFromPortalRef,
    bodyModelRef,
    onEnemyModelReady,
    spawnInLiftRef,
    updateSpawn,
    updatePhase,
  };
};
