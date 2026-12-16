import { FC, memo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  MeshBasicMaterial,
  type Group,
  type Mesh,
} from "three";
import type { Entity } from "koota";

import {
  SpeedRamp,
} from "../../../core/ecs/traits/speedRamp";
import { useSimulationClock } from "../../../core/contexts/SimulationClockContext";
import { useReducedMotion } from "../../../core/hooks/useReducedMotion";

import { EmissiveTorus } from "./primitives/EmissiveTorus";
import {
  STRAP_PLANE_GEOMETRY,
  getStrapMaterial,
} from "./primitives/sharedEffectAssets";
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

// The streaks are flat white speed straps (the same look as the Swift
// upgrade: an additive ribbon that melts out behind the body), trailing on
// the enemy group's -x side (the enemy group's local +x points along the
// path). Length and fade track the current tier, so a higher tier visibly
// throws longer, faster trails for as long as the speed-up lasts.
const BASE_STREAK_COUNT = 3;
// Staggered anchors so the base ribbons read as three distinct lines: they
// used to share z = 0 with near-identical tails, and additive blending
// stacked them into one blown-out blob behind the body. Tails stay >= 1.3 so
// the brightest stretch of each ribbon (its middle band) sits well clear of
// the body silhouette (the body's largest span is `enemySize`, i.e. +/- 0.5
// per axis): a bright band overlapping the dark body reads as a hard slab
// wherever it pokes out past the silhouette.
const STREAK_TAILS: number[] = [1.3, 1.6, 1.9];
const STREAK_Z: number[] = [-0.4, 0, 0.4];
// The straps are ground trails: they sit just above the ground plane (the
// body's feet are at group-y = 0 and its lower volume occupies y > 0), so a
// strap never intersects the body and its bright head can't poke through the
// sides as a hard slab.
const STREAK_HEIGHTS: number[] = [0.012, 0.012, 0.012];
// Strap ribbon proportions, in enemy sizes (matching the Swift upgrade
// straps): 2.6 long by 0.42 wide, lying flat just above the ground.
const STREAK_LENGTH = 2.6;
const STREAK_WIDTH = 0.42;
// Additive ribbons stack where they overlap, so the per-streak opacity is
// kept low: the trail reads bright without blowing out to white as the
// per-step streaks accumulate.
const STREAK_BASE_OPACITY = 0.12;

// Every ramp step adds one more streak at a random spot (a random tail/height
// behind the body), so the trail visibly grows with each speed-up — the
// effect keeps accumulating lines the more of the path the enemy covers.
const EXTRA_STREAKS_MAX = 24;
// The random spot's bounds, in enemy sizes: tails sit behind the body (the
// bright head must never emerge from inside the body), heights stay near the
// ground (the straps are flat ribbons), and the lateral (z) offset spreads
// the lines sideways around the trail axis.
const EXTRA_STREAK_TAIL_MIN = 1.3;
// The band is wide on purpose: with every anchor in the same short corridor
// behind the body, the additive ribbons stack into one saturated white blob
// instead of reading as distinct lines.
const EXTRA_STREAK_TAIL_MAX = 3.6;
const EXTRA_STREAK_HEIGHT_MIN = 0.008;
const EXTRA_STREAK_HEIGHT_MAX = 0.02;
// Lateral spread stays within the body silhouette (+/- 0.5 per axis): a
// ribbon whose middle band sits outside that range renders its bright
// stretch sticking out sideways of the body as a hard slab.
const EXTRA_STREAK_Z_MIN = -0.42;
const EXTRA_STREAK_Z_MAX = 0.42;
// Each new streak is dimmer than the one before it, so the accumulated trail
// reaches a steady, readable density instead of clipping to white the deeper
// the enemy gets into its path.
const EXTRA_STREAK_OPACITY_DECAY = 0.9;

// The one-shot ring that plays when a tier fires (a fresh step), and the
// steady opacity the streaks settle at while the ramp is active.
const RING_PLAY_SECONDS = 0.8;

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
  // The straps share one material instance, so each streak needs its own
  // clone to fade independently (the clone keeps the shared map/program).
  if (!mesh.userData["streakMaterial"]) {
    const clone = (getStrapMaterial() as MeshBasicMaterial).clone();
    mesh.userData["streakMaterial"] = clone;
    mesh.material = clone;
  }
  (mesh.material as MeshBasicMaterial).opacity = opacity;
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
      { tail: number; height: number; lateral: number; opacity: number }[]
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
          const index = extraSpotsRef.current.length;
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
            opacity:
              STREAK_BASE_OPACITY *
              Math.pow(EXTRA_STREAK_OPACITY_DECAY, index),
          });
          extraOrderRef.current = extraSpotsRef.current
            .map((_, index) => index)
            .sort(() => Math.random() - 0.5);
        }
      }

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
      const length = STREAK_LENGTH * enemySize;
      const width = STREAK_WIDTH * enemySize;
      const extraCount = Math.min(
        extraOrderRef.current.length,
        EXTRA_STREAKS_MAX
      );

      // Streaks that no step has claimed yet stay hidden: they sit at the
      // group origin with the shared material's base opacity, and additive
      // blending stacks them into a solid white slab on the body.
      const activeCount = BASE_STREAK_COUNT + extraCount;
      for (let i = 0; i < streakRefs.current.length; i++) {
        const streak = streakRefs.current[i];
        if (streak) streak.visible = i < activeCount;
      }

      for (let i = 0; i < BASE_STREAK_COUNT; i++) {
        const streak = streakRefs.current[i];
        if (!streak) continue;
        const tail = STREAK_TAILS[i] * enemySize;
        streak.position.set(
          -(tail + length / 2),
          STREAK_HEIGHTS[i] * enemySize,
          STREAK_Z[i] * enemySize
        );
        streak.scale.set(length, width, 1);
        setStreakOpacity(streak, STREAK_BASE_OPACITY * streakFade);
      }

      // The extra (one-per-step) streaks: laid out in random draw order, so
      // the trail fills in organically as the steps accumulate.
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
        streak.scale.set(length, width, 1);
        setStreakOpacity(streak, spot.opacity * streakFade);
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
              geometry={STRAP_PLANE_GEOMETRY}
              rotation={[-Math.PI / 2, 0, 0]}
              scale={[STREAK_LENGTH * enemySize, STREAK_WIDTH * enemySize, 1]}
              material={getStrapMaterial()}
            />
          )
        )}
      </group>
    );
  }
);

SpeedRampFX.displayName = "SpeedRampFX";
