import { useFrame } from "@react-three/fiber";
import { memo, useEffect, useMemo, useRef, type FC } from "react";
import {
  DoubleSide,
  MeshStandardMaterial,
  SphereGeometry,
  type Mesh,
} from "three";
import type { Entity } from "koota";

import { useSimulationClock } from "../../../core/contexts/SimulationClockContext";
import { EnemyPhase } from "../../../core/ecs/traits/phase";

// One shared unit sphere for every phase glow (scaled per enemy at the mesh
// level); it is never disposed.
const GLOW_SPHERE_GEOMETRY = new SphereGeometry(1, 12, 12);

// The glow's radius relative to the body radius (the body's model is scaled to
// a diameter of `size * 2`, so its radius is `size`).
const GLOW_RADIUS_RATIO = 1.28;

// The pulse the glow breathes with while the enemy is phased (simulation
// seconds, rad/s, opacity amplitude).
const PULSE_FREQUENCY = 5;
const PULSE_AMPLITUDE = 0.08;
const PHASED_BASE_OPACITY = 0.3;

type PhaseGlowProps = {
  entity: Entity;
  enemySize: number;
  color: string;
};

/**
 * The Phantom's phase telegraph: a soft glow shell hugging the body that
 * breathes while the enemy is phased and fades out while it is solid. Mounted
 * only on enemies that carry the phase behavior (`EnemyPhase` present), inside
 * the `EnemyLocomotion` group so the shell bobs with the body.
 *
 * The opacity is per-enemy (each Phantom's cycle is offset by its spawn
 * time), so the material is per-instance and disposed with the enemy; the
 * opacity eases toward its target on the pause-aware simulation clock, so the
 * fade freezes with the game.
 */
export const PhaseGlow: FC<PhaseGlowProps> = memo(
  ({ entity, enemySize, color }) => {
    const { getSimulationTime, getTimeScale } = useSimulationClock();
    const meshRef = useRef<Mesh>(null);
    const opacityRef = useRef(0);

    const material = useMemo(
      () =>
        new MeshStandardMaterial({
          color,
          emissive: color,
          emissiveIntensity: 0.9,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          side: DoubleSide,
        }),
      [color]
    );
    useEffect(() => () => material.dispose(), [material]);

    useFrame((state, delta) => {
      const phased = entity.get(EnemyPhase)?.isPhased === true;
      const time = getSimulationTime(state.clock.elapsedTime);
      const target = phased
        ? PHASED_BASE_OPACITY + Math.sin(time * PULSE_FREQUENCY) * PULSE_AMPLITUDE
        : 0;
      // Frame-rate-independent ease toward the target (scaled by the time
      // scale so the fade slows into stillness with the world).
      opacityRef.current +=
        (target - opacityRef.current) * Math.min(1, delta * getTimeScale() * 6);
      material.opacity = opacityRef.current;
      if (meshRef.current) {
        meshRef.current.visible = opacityRef.current > 0.01;
      }
    });

    return (
      <mesh
        ref={meshRef}
        geometry={GLOW_SPHERE_GEOMETRY}
        material={material}
        scale={enemySize * GLOW_RADIUS_RATIO}
        visible={false}
      />
    );
  }
);

PhaseGlow.displayName = "PhaseGlow";
