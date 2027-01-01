import { useFrame } from "@react-three/fiber";
import { FC, memo, useEffect, useMemo, useRef } from "react";
import { MeshStandardMaterial, Vector3, type Group, type Mesh } from "three";

import { useReducedMotion } from "../../../app/hooks/useReducedMotion";
import { useLodMode } from "../../contexts/LodContext";
import {
  sampleEffectDetail,
  type EffectDetail,
} from "../../graphics/effectDetail";
import { useSimulationClock } from "../../contexts/SimulationClockContext";
import { getCssColorValue } from "../../../ui/kit/lib/cssUtils";

import { EmissiveParticleSphere } from "./primitives/EmissiveParticleSphere";
import { emissiveMaterialProps } from "./primitives/emissiveMaterial";
import {
  EmissiveTorus,
  type EmissiveTorusMesh,
} from "./primitives/EmissiveTorus";
import {
  PARTICLE_SPHERE_04_GEOMETRY,
  SLOW_TORUS_GEOMETRY,
} from "./primitives/sharedEffectAssets";

type SlowEffectProps = {
  enemySize: number;
};

const PARTICLE_INDICES = [0, 1, 2, 3, 4, 5] as const;

export const SlowEffect: FC<SlowEffectProps> = memo(({ enemySize }) => {
  const { getSimulationTime } = useSimulationClock();
  const reducedMotion = useReducedMotion();
  const mode = useLodMode();
  const groupRef = useRef<Group>(null);
  const detailRef = useRef<EffectDetail | undefined>(undefined);
  const scratch = useMemo(() => new Vector3(), []);
  const startTimeRef = useRef<number | undefined>(undefined);
  const ringRef = useRef<EmissiveTorusMesh>(null);
  const particlesRef = useRef<(Mesh | null)[]>([]);
  const slowColor = getCssColorValue("scene-slow");
  // All 6 particles share one material (identical props, no per-frame
  // material writes) and the module-level 0.04 sphere; the torus unit
  // geometry is scaled per enemy at the mesh level.
  const particleMaterial = useMemo(
    () => new MeshStandardMaterial(emissiveMaterialProps(slowColor, 1, 0.5)),
    [slowColor]
  );

  useEffect(() => () => particleMaterial.dispose(), [particleMaterial]);

  useFrame((state) => {
    if (!groupRef.current) return;
    const now = getSimulationTime(state.clock.elapsedTime);
    startTimeRef.current ??= now;
    const time = reducedMotion ? 0 : now - startTimeRef.current;
    const detail = sampleEffectDetail(
      mode,
      state.camera,
      groupRef.current,
      scratch,
      detailRef.current
    );
    detailRef.current = detail;
    const particleCount = reducedMotion
      ? 0
      : detail === 0
        ? 6
        : detail === 1
          ? 3
          : 0;

    if (ringRef.current) {
      ringRef.current.rotation.y = time * 2;
      const pulse = Math.sin(time * 3) * 0.1 + 1;
      // The unit torus (0.024 tube) scaled uniformly reproduces the old
      // [1.25 * size, 0.03] torus exactly, so the pulse stays uniform.
      ringRef.current.scale.setScalar(enemySize * 1.25 * pulse);
    }

    particlesRef.current.forEach((particle, index) => {
      if (!particle) return;
      particle.visible = index < particleCount;
      if (!particle.visible) return;
      const angle = (index / particleCount) * Math.PI * 2 + time;
      const radius = enemySize * 1.3;
      particle.position.x = Math.cos(angle) * radius;
      particle.position.z = Math.sin(angle) * radius;
      particle.position.y = Math.sin(time * 2 + index) * 0.2;
    });
  });

  return (
    <group ref={groupRef} position={[0, enemySize / 2, 0]}>
      <EmissiveTorus
        ref={ringRef}
        torusArgs={[enemySize * 1.25, 0.03, 8, 32]}
        geometry={SLOW_TORUS_GEOMETRY}
        color={slowColor}
        emissiveIntensity={0.3}
        opacity={0.5}
      />
      {PARTICLE_INDICES.map((index) => (
        <EmissiveParticleSphere
          key={`slow-particle-${index}`}
          ref={(el) => {
            particlesRef.current[index] = el;
          }}
          radius={0.04}
          geometry={PARTICLE_SPHERE_04_GEOMETRY}
          material={particleMaterial}
          color={slowColor}
          emissiveIntensity={1}
          opacity={0.5}
        />
      ))}
    </group>
  );
});

SlowEffect.displayName = "SlowEffect";
