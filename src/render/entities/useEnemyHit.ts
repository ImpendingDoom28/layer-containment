import { useRef, useEffect, useMemo } from "react";
import { MeshStandardMaterial, type Object3D } from "three";

import { getCssColorValue } from "../../ui/kit/lib/cssUtils";

import type { EnemyStateData } from "../../game/ecs/traits/enemy";

export const useEnemyHit = (snapshot: EnemyStateData | undefined) => {
  // `HitFlash` renders a hidden clone of the body re-pointed at `flashMaterial`,
  // so the marker's shape always matches the body; a hit toggles `visible`.
  const hitMarkerRef = useRef<Object3D | null>(null);
  const prevHealthRef = useRef(snapshot?.health ?? 0);
  const hitFlashRef = useRef(0);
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

  const clearHit = () => {
    if (hitFlashRef.current > 0) {
      hitFlashRef.current = 0;
      flashMaterial.opacity = 0;
      if (hitMarkerRef.current) hitMarkerRef.current.visible = false;
    }
  };
  const updateHit = (health: number, scaledDelta: number) => {
    // A drop in health bumps a decaying flash.
    if (health < prevHealthRef.current - 1e-6) {
      hitFlashRef.current = Math.min(
        1,
        hitFlashRef.current + 0.7 + (prevHealthRef.current - health) / 25
      );
    }
    prevHealthRef.current = health;

    if (hitFlashRef.current > 0.004) {
      // Peak below full so the flash never reads as a solid white block.
      flashMaterial.opacity = hitFlashRef.current * flashPeakOpacity;
      if (hitMarkerRef.current) hitMarkerRef.current.visible = true;
      hitFlashRef.current = Math.max(0, hitFlashRef.current - scaledDelta * 5);
    } else if (hitMarkerRef.current?.visible) {
      flashMaterial.opacity = 0;
      hitMarkerRef.current.visible = false;
    }
  };
  return { updateHit, clearHit, flashMaterial, hitMarkerRef };
};
