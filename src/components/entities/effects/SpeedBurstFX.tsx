import { FC, memo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BoxGeometry,
  type Group,
  type Mesh,
  type MeshStandardMaterial,
} from "three";
import type { Entity } from "koota";

import {
  SPEED_BURST_WINDOW_SECONDS,
  SpeedBurst,
  getSpeedBurstMultiplier,
} from "../../../core/ecs/traits/speedBurst";
import { useSimulationClock } from "../../../core/contexts/SimulationClockContext";
import { useReducedMotion } from "../../../core/hooks/useReducedMotion";

import { EmissiveTorus } from "./primitives/EmissiveTorus";
import {
  applyDualRingBurst,
  type DualRingBurstSpec,
} from "./utils/dualRingBurst";

type SpeedBurstFXProps = {
  entity: Entity;
  enemySize: number;
  color: string;
};

// The burst is rendered in the enemy's own color (a white-hot ring + streaks
// trailing behind it), so a speed-up reads as the body "igniting" and rushing
// forward instead of as a separate generic flash.
const RING_RADIUS = 1.2;
// Unit torus geometry (major radius 1); the mesh is scaled to
// RING_RADIUS * enemySize so the ring is proportional to the body.
const TORUS_ARGS: [number, number, number, number] = [1, 0.07, 8, 32];
const sharedUnitBox = new BoxGeometry(1, 1, 1);

// Streaks trail behind the body (the enemy group's local +x points along the
// path): length and fade track the burst progress and the current tier, so a
// higher tier visibly throws longer, faster trails.
const STREAK_COUNT = 3;
const STREAK_TAILS: number[] = [0.8, 1.15, 0.6];
const STREAK_HEIGHTS: number[] = [0.35, 0.85, 1.35];
const STREAK_THICKNESS = 0.08;
const STREAK_MIN_LENGTH = 0.4;
const STREAK_MAX_LENGTH = 1.9;

const BURST_SPEC: DualRingBurstSpec = {
  baseScale: 1, // overridden per-enemy below (see burstSpec)
  ring1: {
    scale: (p, b) => b * (1 + p * 1.4),
    opacity: (p) => (1 - p) * 0.6,
  },
  ring2: {
    scale: (p, b) => b * (1 + p * 0.8),
    opacity: (p) => (1 - p * 0.85) * 0.4,
  },
};

const setStreakOpacity = (mesh: Mesh | null, opacity: number): void => {
  if (!mesh) return;
  (mesh.material as MeshStandardMaterial).opacity = opacity;
};

/**
 * Enemy-anchored visuals for a speed-burst window: while `burstUntil` is
 * ahead of the simulation clock an expanding double ring fires around the
 * body and streaks trail behind it (the group's local +x is the travel
 * direction, so -x is "behind"). The ring plays over the whole
 * `SPEED_BURST_WINDOW_SECONDS` window; the streak length and fade follow the
 * current tier's multiplier. Everything is driven imperatively in
 * `useFrame` (no per-frame re-renders) and runs on the simulation clock, so
 * the effect freezes with the game. Under reduced motion the window still
 * shows (the burst is a gameplay state the player must see) but the rings and
 * streaks hold a fixed readable frame instead of expanding and fading. The
 * component is mounted while the `SpeedBurst` trait is present (until the
 * enemy dies or reaches the path end) and draws only while a burst window is
 * in flight.
 */
export const SpeedBurstFX: FC<SpeedBurstFXProps> = memo(
  ({ entity, enemySize, color }) => {
    const { getSimulationTime } = useSimulationClock();
    const reducedMotion = useReducedMotion();

    const groupRef = useRef<Group>(null);
    const ring1Ref = useRef<Mesh>(null);
    const ring2Ref = useRef<Mesh>(null);
    const streakRefs = useRef<(Mesh | null)[]>([]);

    const burstSpec: DualRingBurstSpec = {
      ...BURST_SPEC,
      baseScale: RING_RADIUS * enemySize,
    };

    useFrame((state) => {
      const now = getSimulationTime(state.clock.elapsedTime);
      const burst = entity.get(SpeedBurst);
      const active = !!burst && burst.burstUntil > now;
      if (!active) {
        // No window in flight: hide the whole group (no draw calls) and leave
        // it fully faded.
        if (groupRef.current) groupRef.current.visible = false;
        applyDualRingBurst(ring1Ref.current, ring2Ref.current, 1, burstSpec);
        for (const streak of streakRefs.current) setStreakOpacity(streak, 0);
        return;
      }
      if (groupRef.current) groupRef.current.visible = true;

      const remaining = burst.burstUntil - now;
      const progress = reducedMotion
        ? 0.45
        : Math.min(1, 1 - remaining / SPEED_BURST_WINDOW_SECONDS);

      applyDualRingBurst(
        ring1Ref.current,
        ring2Ref.current,
        progress,
        burstSpec
      );

      const multiplier = getSpeedBurstMultiplier(burst.config, burst.steps);
      const tierT = Math.min(
        1,
        Math.max(0, (multiplier - 1) / (burst.config.maxMultiplier - 1))
      );
      const length =
        (STREAK_MIN_LENGTH +
          tierT * (STREAK_MAX_LENGTH - STREAK_MIN_LENGTH)) *
        enemySize;

      for (let i = 0; i < STREAK_COUNT; i++) {
        const streak = streakRefs.current[i];
        if (!streak) continue;
        const tail = STREAK_TAILS[i] * enemySize;
        streak.position.set(
          -(tail + length / 2),
          STREAK_HEIGHTS[i] * enemySize,
          0
        );
        streak.scale.set(length, STREAK_THICKNESS * enemySize, STREAK_THICKNESS * enemySize);
        setStreakOpacity(streak, (1 - progress) * 0.7);
      }
    });

    return (
      <group ref={groupRef} visible={false}>
        <EmissiveTorus
          ref={ring1Ref}
          torusArgs={TORUS_ARGS}
          position={[0, 0.08 * enemySize, 0]}
          scale={RING_RADIUS * enemySize}
          color="#ffffff"
          emissiveIntensity={1.4}
          opacity={0}
        />
        <EmissiveTorus
          ref={ring2Ref}
          torusArgs={TORUS_ARGS}
          position={[0, 0.08 * enemySize, 0]}
          scale={RING_RADIUS * enemySize * 0.8}
          color={color}
          emissiveIntensity={1.2}
          opacity={0}
        />
        {Array.from({ length: STREAK_COUNT }, (_, index) => (
          <mesh
            key={`burst-streak-${index}`}
            ref={(el) => {
              if (el) streakRefs.current[index] = el;
            }}
            geometry={sharedUnitBox}
          >
            <meshStandardMaterial
              color={color}
              emissive={color}
              emissiveIntensity={1.4}
              transparent
              opacity={0}
            />
          </mesh>
        ))}
      </group>
    );
  }
);

SpeedBurstFX.displayName = "SpeedBurstFX";
