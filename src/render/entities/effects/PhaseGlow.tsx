import { useFrame } from "@react-three/fiber";
import { memo, useEffect, useMemo, useRef, type FC } from "react";
import {
  DoubleSide,
  MeshStandardMaterial,
  SphereGeometry,
  type Mesh,
} from "three";
import type { Entity } from "koota";

import { useReducedMotion } from "../../../app/hooks/useReducedMotion";
import { useSimulationClock } from "../../contexts/SimulationClockContext";
import { EnemyPhase } from "../../../game/ecs/traits/phase";

// One shared unit sphere for every phase glow (scaled per enemy); never disposed.
const GLOW_SPHERE_GEOMETRY = new SphereGeometry(1, 12, 12);

// The glow's radius relative to the body radius.
const GLOW_RADIUS_RATIO = 1.28;

// The pulse the glow breathes with while phased (sim seconds, rad/s, amplitude).
const PULSE_FREQUENCY = 5;
const PULSE_AMPLITUDE = 0.08;
const PHASED_BASE_OPACITY = 0.3;

type PhaseGlowProps = {
  entity: Entity;
  enemySize: number;
  color: string;
};

/** The Phantom's phase telegraph: a glow shell that breathes while phased and fades while solid. The material is per-instance (each cycle is offset by spawn time) and the opacity eases on the pause-aware simulation clock. */
export const PhaseGlow: FC<PhaseGlowProps> = memo(
  ({ entity, enemySize, color }) => {
    const reducedMotion = useReducedMotion();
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
        ? PHASED_BASE_OPACITY +
          (reducedMotion
            ? 0
            : Math.sin(time * PULSE_FREQUENCY) * PULSE_AMPLITUDE)
        : 0;
      // Frame-rate-independent ease, scaled by the time scale so the fade
      // slows with the world.
      if (reducedMotion) opacityRef.current = target;
      else
        opacityRef.current +=
          (target - opacityRef.current) *
          Math.min(1, delta * getTimeScale() * 6);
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
