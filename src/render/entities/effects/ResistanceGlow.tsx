import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import { type Mesh } from "three";

import { useReducedMotion } from "../../../app/hooks/useReducedMotion";
import { useSimulationClock } from "../../contexts/SimulationClockContext";
import { GLOW_SHELL_GEOMETRY } from "./primitives/UpgradeVisualGeometries";
import { getEmissiveMaterial } from "./upgradeAssets";
import { type UpgradePartProps } from "./upgradeLayout";

export const ResistanceGlow = ({ enemySize, layout }: UpgradePartProps) => {
  const { getSimulationTime } = useSimulationClock();
  const reducedMotion = useReducedMotion();
  const glowRef = useRef<Mesh>(null);
  const startTime = useRef<number | undefined>(undefined);
  useFrame((state) => {
    const now = getSimulationTime(state.clock.elapsedTime);
    startTime.current ??= now;
    const pulse = reducedMotion
      ? 1
      : 1 + Math.sin((now - startTime.current) * 2.4) * 0.04;

    if (layout.hasGlow && glowRef.current) {
      glowRef.current.scale.setScalar(enemySize * layout.glowScale * pulse);
    }
  });
  return (
    <mesh
      ref={glowRef}
      position={[0, enemySize * 0.5, 0]}
      scale={enemySize * layout.glowScale}
      geometry={GLOW_SHELL_GEOMETRY}
      material={getEmissiveMaterial(layout.glowColor, layout.glowOpacity, 1.2)}
    />
  );
};
