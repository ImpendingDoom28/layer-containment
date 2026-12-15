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
  SpeedRamp,
  getSpeedRampMultiplier,
} from "../../../core/ecs/traits/speedRamp";
import { useSimulationClock } from "../../../core/contexts/SimulationClockContext";
import { useReducedMotion } from "../../../core/hooks/useReducedMotion";

import { EmissiveTorus } from "./primitives/EmissiveTorus";
import {
  applyDualRingBurst,
  type DualRingBurstSpec,
} from "./utils/dualRingBurst";

type SpeedRampFXProps = {
  entity: Entity;
  enemySize: number;
  color: string;
};

// The ramp is rendered in the enemy's own color (the second ring takes the
// body color; the first ring and the streaks are white/gray-white), so each
// speed-up reads as the body "igniting" and rushing forward instead of as a
// separate generic flash.
const RING_RADIUS = 1.2;
// Unit torus geometry (major radius 1); the mesh is scaled to
// RING_RADIUS * enemySize so the ring is proportional to the body.
const TORUS_ARGS: [number, number, number, number] = [1, 0.07, 8, 32];
const sharedUnitBox = new BoxGeometry(1, 1, 1);

// The base streaks trail behind the body (the enemy group's local +x points
// along the path): length and fade track the current tier, so a higher tier
// visibly throws longer, faster trails for as long as the speed-up lasts.
const BASE_STREAK_COUNT = 3;
const STREAK_TAILS: number[] = [0.8, 1.15, 0.6];
const STREAK_HEIGHTS: number[] = [0.35, 0.85, 1.35];
const STREAK_THICKNESS = 0.08;
const STREAK_MIN_LENGTH = 0.2;
const STREAK_MAX_LENGTH = 0.95;
// The streaks are grayish-white (not the enemy's color) so they read as the
// same "blow" as the per-step ring burst rather than as a body-colored trail.
const STREAK_COLOR = "#e5e7eb";

// Every ramp step adds one more streak at a random spot (a random tail/height
// behind the body), so the trail visibly grows with each speed-up — the
// effect keeps accumulating lines the more of the path the enemy covers.
const EXTRA_STREAKS_MAX = 24;
// The random spot's bounds, in enemy sizes: tails sit behind the body,
// heights span the body's lower half up to a bit above its middle, and the
// lateral (z) offset spreads the lines sideways around the trail axis.
const EXTRA_STREAK_TAIL_MIN = 0.4;
const EXTRA_STREAK_TAIL_MAX = 1.6;
const EXTRA_STREAK_HEIGHT_MIN = -0.1;
const EXTRA_STREAK_HEIGHT_MAX = 0.7;
const EXTRA_STREAK_Z_MIN = -0.5;
const EXTRA_STREAK_Z_MAX = 0.5;

// The one-shot ring that plays when a tier fires (a fresh step), and the
// steady opacity the streaks settle at while the ramp is active.
const RING_PLAY_SECONDS = 0.8;
const STREAK_OPACITY = 0.7;

const RAMP_SPEC: DualRingBurstSpec = {
  baseScale: 1, // overridden per-enemy below (see rampSpec)
  ring1: {
    scale: (p, b) => b * (1 + p * 1.4),
    opacity: (p) => (1 - p) * 0.6,
  },
  ring2: {
    scale: (p, b) => b * (1 + p * 0.8),
    // Fades to fully transparent at p = 1 (a one-shot burst must not leave a
    // faint ring behind for the rest of the walk).
    opacity: (p) => Math.max(0, 1 - p * 1.15) * 0.4,
  },
};

const setStreakOpacity = (mesh: Mesh | null, opacity: number): void => {
  if (!mesh) return;
  (mesh.material as MeshStandardMaterial).opacity = opacity;
};

/**
 * Enemy-anchored visuals for the permanent speed ramp: each time the enemy
 * crosses a ramp step (`steps` grows) a one-shot expanding double ring fires
 * around the body, one more speed streak is added at a random spot behind it,
 * and the streaks then stay visible for the rest of the walk — length and
 * fade follow the current tier's multiplier, so a higher tier visibly throws
 * longer, faster trails — until the trait goes away (death / path end). The
 * trail therefore accumulates one line per step, growing more and more the
 * deeper the enemy gets into its path. Everything is driven imperatively in
 * `useFrame` (no per-frame re-renders) and runs on the simulation clock, so
 * the effect freezes with the game. Under reduced motion the ring and
 * streaks hold a fixed readable frame instead of expanding and fading (the
 * ramp is a gameplay state the player must see). The component is mounted
 * while the `SpeedRamp` trait is present (until the enemy dies or reaches
 * the path end).
 */
export const SpeedRampFX: FC<SpeedRampFXProps> = memo(
  ({ entity, enemySize, color }) => {
    const { getSimulationTime } = useSimulationClock();
    const reducedMotion = useReducedMotion();

    const groupRef = useRef<Group>(null);
    const ring1Ref = useRef<Mesh>(null);
    const ring2Ref = useRef<Mesh>(null);
    const streakRefs = useRef<(Mesh | null)[]>([]);
    // The tier the ring was last fired for and the sim time it fired at
    // (`-1` = not fired yet); a `steps` change re-arms the one-shot.
    const firedForStepRef = useRef(-1);
    const ringStartedAtRef = useRef(-1);
    // The random spots of the extra (one-per-step) streaks, drawn in random
    // order so the trail grows organically instead of filling a fixed row.
    const extraSpotsRef = useRef<
      { tail: number; height: number; lateral: number }[]
    >([]);
    const extraOrderRef = useRef<number[]>([]);

    const rampSpec: DualRingBurstSpec = {
      ...RAMP_SPEC,
      baseScale: RING_RADIUS * enemySize,
    };

    useFrame((state) => {
      const now = getSimulationTime(state.clock.elapsedTime);
      const ramp = entity.get(SpeedRamp);
      if (!ramp) {
        // The trait is gone (dead or reached the path end): hide the whole
        // group (no draw calls) and leave it fully faded.
        if (groupRef.current) groupRef.current.visible = false;
        applyDualRingBurst(ring1Ref.current, ring2Ref.current, 1, rampSpec);
        for (const streak of streakRefs.current) setStreakOpacity(streak, 0);
        return;
      }
      if (groupRef.current) groupRef.current.visible = true;

      // A new tier: fire the one-shot ring and roll one more random spot for
      // the extra streak (the trail accumulates one line per step). The spawn
      // state (steps = 0, base speed) is recorded as the baseline without
      // firing — the ring is the per-tier signal, so it only plays for a step
      // above zero.
      if (ramp.steps !== firedForStepRef.current) {
        const firstStep = firedForStepRef.current < 0;
        firedForStepRef.current = ramp.steps;
        if (!firstStep || ramp.steps > 0) {
          ringStartedAtRef.current = now;
        }
        if (!firstStep && ramp.steps > 0) {
          extraSpotsRef.current.push({
            tail:
              EXTRA_STREAK_TAIL_MIN +
              Math.random() * (EXTRA_STREAK_TAIL_MAX - EXTRA_STREAK_TAIL_MIN),
            height:
              EXTRA_STREAK_HEIGHT_MIN +
              Math.random() *
                (EXTRA_STREAK_HEIGHT_MAX - EXTRA_STREAK_HEIGHT_MIN),
            lateral:
              EXTRA_STREAK_Z_MIN +
              Math.random() * (EXTRA_STREAK_Z_MAX - EXTRA_STREAK_Z_MIN),
          });
          extraOrderRef.current = extraSpotsRef.current
            .map((_, index) => index)
            .sort(() => Math.random() - 0.5);
        }
      }

      const multiplier = getSpeedRampMultiplier(ramp.config, ramp.steps);
      const tierT = Math.min(
        1,
        Math.max(0, (multiplier - 1) / (ramp.config.maxMultiplier - 1))
      );

      const ringElapsed = now - ringStartedAtRef.current;
      const ringProgress = reducedMotion
        ? 0.45
        : Math.min(1, Math.max(0, ringElapsed / RING_PLAY_SECONDS));
      applyDualRingBurst(
        ring1Ref.current,
        ring2Ref.current,
        ringProgress,
        rampSpec
      );

      // While the ring plays the streaks share its fade; once it is done they
      // settle at the steady opacity (the speed-up is permanent, so the
      // trails are too — they only scale with the tier).
      const streakFade = reducedMotion ? 1 : Math.min(1, ringProgress * 4);
      const length =
        (STREAK_MIN_LENGTH +
          tierT * (STREAK_MAX_LENGTH - STREAK_MIN_LENGTH)) *
        enemySize;

      for (let i = 0; i < BASE_STREAK_COUNT; i++) {
        const streak = streakRefs.current[i];
        if (!streak) continue;
        const tail = STREAK_TAILS[i] * enemySize;
        streak.position.set(
          -(tail + length / 2),
          STREAK_HEIGHTS[i] * enemySize,
          0
        );
        streak.scale.set(length, STREAK_THICKNESS * enemySize, STREAK_THICKNESS * enemySize);
        setStreakOpacity(streak, STREAK_OPACITY * streakFade);
      }

      // The extra (one-per-step) streaks: laid out in random draw order, so
      // the trail fills in organically as the steps accumulate.
      const extraCount = Math.min(
        extraOrderRef.current.length,
        EXTRA_STREAKS_MAX
      );
      for (let i = 0; i < extraCount; i++) {
        const streak = streakRefs.current[BASE_STREAK_COUNT + i];
        if (!streak) continue;
        const spot = extraSpotsRef.current[extraOrderRef.current[i]];
        if (!spot) continue;
        const tail = spot.tail * enemySize;
        streak.position.set(
          -(tail + length / 2),
          spot.height * enemySize,
          spot.lateral * enemySize
        );
        streak.scale.set(length, STREAK_THICKNESS * enemySize, STREAK_THICKNESS * enemySize);
        setStreakOpacity(streak, STREAK_OPACITY * streakFade);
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
        {Array.from(
          { length: BASE_STREAK_COUNT + EXTRA_STREAKS_MAX },
          (_, index) => (
            <mesh
              key={`ramp-streak-${index}`}
              ref={(el) => {
                if (el) streakRefs.current[index] = el;
              }}
              geometry={sharedUnitBox}
            >
              <meshStandardMaterial
                color={STREAK_COLOR}
                emissive={STREAK_COLOR}
                emissiveIntensity={1.4}
                transparent
                opacity={0}
              />
            </mesh>
          )
        )}
      </group>
    );
  }
);

SpeedRampFX.displayName = "SpeedRampFX";
