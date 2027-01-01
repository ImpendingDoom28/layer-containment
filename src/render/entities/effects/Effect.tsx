import { memo, useLayoutEffect, useRef } from "react";
import { Color, Vector3, type Group } from "three";

import type { EffectData } from "../../../game/ecs/traits/effect";
import {
  sampleEffectDetail,
  type EffectDetail,
} from "../../graphics/effectDetail";
import { markDynamic } from "../../graphics/freezeSubtree";
import { useBurstFrames, type BurstFrame } from "./BurstEffects";
import {
  EmissiveTorus,
  type EmissiveTorusMesh,
} from "./primitives/EmissiveTorus";
import {
  EFFECT_TORUS_INNER_GEOMETRY,
  EFFECT_TORUS_OUTER_GEOMETRY,
} from "./primitives/sharedEffectAssets";
import {
  EFFECT_DUAL_RING_BURST_SPEC,
  applyDualRingBurst,
} from "./utils/dualRingBurst";
import { getEffectProgress } from "./utils/effectProgress";

type EffectProps = {
  position: [number, number, number];
  color: string;
  kind: EffectData["type"] | "death" | "sale";
  duration: number;
  onComplete: () => void;
};

const PARTICLE_DIRECTIONS = Array.from({ length: 8 }, (_, i) => {
  const angle = (i / 8) * Math.PI * 2;
  return [Math.cos(angle), Math.sin(angle)] as const;
});
const STATIC_POSE = 0.3;

export const Effect = memo(
  ({ position, color, kind, duration, onComplete }: EffectProps) => {
    const frames = useBurstFrames();
    const groupRef = useRef<Group>(null);
    const ring1Ref = useRef<EmissiveTorusMesh>(null);
    const ring2Ref = useRef<EmissiveTorusMesh>(null);
    const onCompleteRef = useRef(onComplete);
    const [x, y, z] = position;

    useLayoutEffect(() => {
      onCompleteRef.current = onComplete;
    }, [onComplete]);

    useLayoutEffect(() => {
      const group = groupRef.current;
      const inner = ring2Ref.current;
      if (!group || !inner) return;

      markDynamic(group);
      const particleColor = new Color(color);
      const scratch = new Vector3();
      let startedAt: number | undefined;
      let spawnDetail: EffectDetail | undefined;
      const advance: BurstFrame = (
        now,
        camera,
        mode,
        reducedMotion,
        addParticle
      ) => {
        startedAt ??= now;
        const progress = getEffectProgress(now, startedAt, duration);
        if (progress === 1) {
          group.visible = false;
          onCompleteRef.current();
          return false;
        }

        spawnDetail ??= sampleEffectDetail("lod", camera, group, scratch);
        const detail = mode === "none" ? 0 : spawnDetail;
        const pose = reducedMotion ? STATIC_POSE : progress;
        group.visible = true;
        inner.visible = detail === 0 && !reducedMotion;
        applyDualRingBurst(
          ring1Ref.current,
          inner.visible ? inner : null,
          pose,
          EFFECT_DUAL_RING_BURST_SPEC
        );

        if (!reducedMotion && detail !== 2) {
          const step = detail === 0 ? 1 : 2;
          const distance = progress * 1.5;
          const height = y + progress * 0.5;
          for (let i = 0; i < PARTICLE_DIRECTIONS.length; i += step) {
            const [dx, dz] = PARTICLE_DIRECTIONS[i];
            addParticle(
              x + dx * distance,
              height,
              z + dz * distance,
              particleColor,
              1 - progress
            );
          }
        }
        return true;
      };
      frames.add(advance);
      return () => {
        frames.delete(advance);
      };
    }, [frames, color, duration, x, y, z]);

    return (
      <group
        ref={groupRef}
        name={`burst-${kind}`}
        position={position}
        visible={false}
      >
        <EmissiveTorus
          ref={ring1Ref}
          torusArgs={[0.3, 0.05, 8, 32]}
          geometry={EFFECT_TORUS_OUTER_GEOMETRY}
          color={color}
          emissiveIntensity={0.5}
          opacity={0.6}
        />
        <EmissiveTorus
          ref={ring2Ref}
          torusArgs={[0.25, 0.03, 8, 32]}
          geometry={EFFECT_TORUS_INNER_GEOMETRY}
          color={color}
          emissiveIntensity={0.3}
          opacity={0.4}
        />
      </group>
    );
  }
);

Effect.displayName = "Effect";
