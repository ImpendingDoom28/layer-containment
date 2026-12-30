import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import { type Mesh } from "three";

import { useSimulationClock } from "../../../core/contexts/SimulationClockContext";
import { GLOW_SHELL_GEOMETRY } from "./primitives/UpgradeVisualGeometries";
import { getEmissiveMaterial } from "./upgradeAssets";
import { type UpgradePartProps } from "./upgradeLayout";

export const ResistanceGlow = ({ enemySize, layout }: UpgradePartProps) => {
  const { getTimeScale } = useSimulationClock();
  const timeRef = useRef(0);
  const glowRef = useRef<Mesh>(null);
  useFrame((_state, delta) => {
    const scaledDelta = delta * getTimeScale();
    timeRef.current += scaledDelta;
    const time = timeRef.current;
    const pulse = 1 + Math.sin(time * 2.4) * 0.04;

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
