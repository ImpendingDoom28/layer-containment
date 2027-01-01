import { memo, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type { Entity } from "koota";
import { Vector3, type Group } from "three";

import { useReducedMotion } from "../../../app/hooks/useReducedMotion";
import { useLodMode } from "../../contexts/LodContext";
import { useSimulationClock } from "../../contexts/SimulationClockContext";
import {
  sampleEffectDetail,
  type EffectDetail,
} from "../../graphics/effectDetail";
import type { HealPulseConfig } from "../../../game/types/game";
import { EnemyState } from "../../../game/ecs/traits/enemy";
import { didHealPulseJustReschedule } from "../../../game/mechanics/enemyMedicPulse";
import { getCssColorValue } from "../../../ui/kit/lib/cssUtils";
import {
  EmissiveTorus,
  type EmissiveTorusMesh,
} from "./primitives/EmissiveTorus";
import {
  MEDIC_BURST_RING1_GEOMETRY,
  MEDIC_BURST_RING2_GEOMETRY,
} from "./primitives/sharedEffectAssets";
import {
  MEDIC_BURST_BASE_RING_MAJOR_RADIUS,
  applyDualRingBurst,
  getMedicHealBurstSpec,
} from "./utils/dualRingBurst";
import { getEffectProgress } from "./utils/effectProgress";

type MedicHealBurstEffectProps = {
  entity: Entity;
  healPulse: HealPulseConfig;
  color: string;
};

const BURST_DURATION = 0.45;

export const MedicHealBurstEffect = memo(
  ({ entity, healPulse, color }: MedicHealBurstEffectProps) => {
    const { getEffectTime } = useSimulationClock();
    const reducedMotion = useReducedMotion();
    const mode = useLodMode();
    const groupRef = useRef<Group>(null);
    const ring1Ref = useRef<EmissiveTorusMesh>(null);
    const ring2Ref = useRef<EmissiveTorusMesh>(null);
    const prevNextAtRef = useRef<number | undefined>(undefined);
    const burstStart = useRef<number | null>(null);
    const spawnDetail = useRef<EffectDetail>(0);
    const scratch = useMemo(() => new Vector3(), []);
    const glowColor = getCssColorValue("scene-portal-glow");
    const spec = useMemo(
      () =>
        getMedicHealBurstSpec(
          healPulse.radius / MEDIC_BURST_BASE_RING_MAJOR_RADIUS
        ),
      [healPulse.radius]
    );

    useFrame((state) => {
      const group = groupRef.current;
      const inner = ring2Ref.current;
      if (!group || !inner) return;

      const nextHealPulseAt = entity.get(EnemyState)?.nextHealPulseAt;
      const now = getEffectTime(state.clock.elapsedTime);
      if (
        didHealPulseJustReschedule(
          prevNextAtRef.current,
          nextHealPulseAt,
          healPulse.intervalSeconds
        )
      ) {
        burstStart.current = now;
        spawnDetail.current = sampleEffectDetail(
          "lod",
          state.camera,
          group,
          scratch
        );
      }
      prevNextAtRef.current = nextHealPulseAt;

      if (burstStart.current === null) return;
      const progress = getEffectProgress(
        now,
        burstStart.current,
        BURST_DURATION
      );
      group.visible = progress < 1;
      if (!group.visible) {
        burstStart.current = null;
        return;
      }

      inner.visible =
        !reducedMotion && (mode === "none" || spawnDetail.current === 0);
      applyDualRingBurst(
        ring1Ref.current,
        inner.visible ? inner : null,
        reducedMotion ? 0.35 : progress,
        spec
      );
    });

    return (
      <group ref={groupRef} position={[0, 0.02, 0]} visible={false}>
        <EmissiveTorus
          ref={ring1Ref}
          torusArgs={[MEDIC_BURST_BASE_RING_MAJOR_RADIUS, 0.06, 8, 32]}
          geometry={MEDIC_BURST_RING1_GEOMETRY}
          color={glowColor}
          emissiveIntensity={0.55}
          opacity={0}
        />
        <EmissiveTorus
          ref={ring2Ref}
          torusArgs={[MEDIC_BURST_BASE_RING_MAJOR_RADIUS * 0.88, 0.04, 8, 32]}
          geometry={MEDIC_BURST_RING2_GEOMETRY}
          color={color}
          emissiveIntensity={0.35}
          opacity={0}
        />
      </group>
    );
  }
);

MedicHealBurstEffect.displayName = "MedicHealBurstEffect";
