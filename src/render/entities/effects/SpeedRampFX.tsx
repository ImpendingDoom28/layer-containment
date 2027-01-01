import { FC, memo, useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { MeshBasicMaterial, type Group, type Mesh } from "three";
import type { Entity } from "koota";

import { SpeedRamp } from "../../../game/ecs/traits/speedRamp";
import { useSimulationClock } from "../../contexts/SimulationClockContext";
import { useReducedMotion } from "../../../app/hooks/useReducedMotion";

import {
  EmissiveTorus,
  type EmissiveTorusMesh,
} from "./primitives/EmissiveTorus";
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

// Rendered in the enemy's own color (ring 2 takes the body color) so each
// speed-up reads as the body "igniting" rather than a generic flash.
const RING_RADIUS = 1.2;
// Unit torus (major radius 1), scaled to RING_RADIUS * enemySize at render.
const TORUS_ARGS: [number, number, number, number] = [1, 0.07, 8, 32];

// Flat white additive speed straps (the Swift-strap look) trailing on the
// group's -x side (local +x points along the path); length and fade track the
// current tier.
const BASE_STREAK_COUNT = 3;
// All streaks dock at the body's rear edge (-1.0) instead of staggered tails,
// reading as one tight bunch hugging the model; lateral offsets stay inside
// the body silhouette (+/- 0.5) so a ribbon's bright band never pokes out.
const STREAK_TAILS: number[] = [1.0, 1.0, 1.0];
const STREAK_Z: number[] = [-0.4, 0, 0.4];
// Ground trails: just above the ground plane (feet at group-y = 0) so a strap
// never intersects the body or pokes through the sides.
const STREAK_HEIGHTS: number[] = [0.012, 0.012, 0.012];
// Ribbon proportions in enemy sizes (half the Swift strap's 2.6 x 0.42).
const STREAK_LENGTH = 1.3;
const STREAK_WIDTH = 0.21;
// Additive ribbons stack where they overlap, so per-streak opacity stays low.
const STREAK_BASE_OPACITY = 0.12;

// Each ramp step adds one streak at the body's rear edge, so the trail grows
// with each speed-up.
const EXTRA_STREAKS_MAX = 24;
// Random spot bounds in enemy sizes; only the tail is fixed (see below).
const EXTRA_STREAK_HEIGHT_MIN = 0.008;
const EXTRA_STREAK_HEIGHT_MAX = 0.02;
// Lateral spread stays within the body silhouette (+/- 0.5) or the bright band sticks out sideways.
const EXTRA_STREAK_Z_MIN = -0.42;
const EXTRA_STREAK_Z_MAX = 0.42;
// Fixed tail: the body's rear edge, same anchor as the base ribbons.
const EXTRA_STREAK_TAIL = 1.0;
// Each new streak is dimmer than the last, so the trail reaches a steady
// density instead of clipping to white.
const EXTRA_STREAK_OPACITY_DECAY = 0.9;

// One-shot ring duration when a tier fires, in seconds.
const RING_PLAY_SECONDS = 0.8;

const RAMP_SPEC: DualRingBurstSpec = {
  baseScale: 1, // overridden per-enemy below (see rampSpec)
  ring1: {
    scale: (p, b) => b * (1 + p * 1.4),
    opacity: (p) => (1 - p) * 0.6,
  },
  ring2: {
    scale: (p, b) => b * (1 + p * 0.8),
    // Must reach fully transparent at p = 1 (no faint ring left behind).
    opacity: (p) => Math.max(0, 1 - p * 1.15) * 0.4,
  },
};

/**
 * Enemy-anchored speed-ramp visuals: each ramp step fires a one-shot double
 * ring and adds one accumulating streak (length/fade follow the tier). Driven
 * imperatively in `useFrame` on the simulation clock; under reduced motion it
 * holds a fixed readable frame (the ramp is a gameplay state).
 */
export const SpeedRampFX: FC<SpeedRampFXProps> = memo(
  ({ entity, enemySize, color }) => {
    const { getSimulationTime } = useSimulationClock();
    const reducedMotion = useReducedMotion();

    const groupRef = useRef<Group>(null);
    const ring1Ref = useRef<EmissiveTorusMesh>(null);
    const ring2Ref = useRef<EmissiveTorusMesh>(null);
    const streakRefs = useRef<(Mesh | null)[]>([]);
    const streakMaterials = useRef(new Map<Mesh, MeshBasicMaterial>());
    useEffect(() => {
      const owned = streakMaterials.current;
      return () => {
        for (const [streak, material] of owned) {
          streak.material = getStrapMaterial();
          material.dispose();
        }
        owned.clear();
      };
    }, []);

    const setStreakOpacity = (mesh: Mesh | null, opacity: number) => {
      if (!mesh) return;
      let material = streakMaterials.current.get(mesh);
      if (!material) {
        material = getStrapMaterial().clone();
        streakMaterials.current.set(mesh, material);
        mesh.material = material;
      }
      material.opacity = opacity;
    };
    // Last-fired tier and its sim time (-1 = not fired); a `steps` change re-arms the one-shot.
    const firedForStepRef = useRef(-1);
    const ringStartedAtRef = useRef(-1);
    // Random spots of the extra streaks, drawn in random order so the trail grows organically.
    const extraSpotsRef = useRef<
      { height: number; lateral: number; opacity: number }[]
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
        // Trait gone (dead / path end): hide the group and fade out.
        if (groupRef.current) groupRef.current.visible = false;
        applyDualRingBurst(ring1Ref.current, ring2Ref.current, 1, rampSpec);
        for (const streak of streakRefs.current) setStreakOpacity(streak, 0);
        return;
      }
      if (groupRef.current) groupRef.current.visible = true;

      // Spawn state (steps = 0) is recorded as baseline without firing the ring.
      if (ramp.steps !== firedForStepRef.current) {
        const firstStep = firedForStepRef.current < 0;
        firedForStepRef.current = ramp.steps;
        if (!firstStep || ramp.steps > 0) {
          ringStartedAtRef.current = now;
        }
        if (!firstStep && ramp.steps > 0) {
          const index = extraSpotsRef.current.length;
          extraSpotsRef.current.push({
            height:
              EXTRA_STREAK_HEIGHT_MIN +
              Math.random() *
                (EXTRA_STREAK_HEIGHT_MAX - EXTRA_STREAK_HEIGHT_MIN),
            lateral:
              EXTRA_STREAK_Z_MIN +
              Math.random() * (EXTRA_STREAK_Z_MAX - EXTRA_STREAK_Z_MIN),
            opacity:
              STREAK_BASE_OPACITY * Math.pow(EXTRA_STREAK_OPACITY_DECAY, index),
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

      // Streaks share the ring's fade, then settle at the steady opacity.
      const streakFade = reducedMotion ? 1 : Math.min(1, ringProgress * 4);
      const length = STREAK_LENGTH * enemySize;
      const width = STREAK_WIDTH * enemySize;
      const extraCount = Math.min(
        extraOrderRef.current.length,
        EXTRA_STREAKS_MAX
      );

      // Unclaimed streaks stay hidden: at the group origin they'd stack into a
      // solid white slab on the body via additive blending.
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

      for (let i = 0; i < extraCount; i++) {
        const streak = streakRefs.current[BASE_STREAK_COUNT + i];
        if (!streak) continue;
        const spot = extraSpotsRef.current[extraOrderRef.current[i]];
        if (!spot) continue;
        const tail = EXTRA_STREAK_TAIL * enemySize;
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
                streakRefs.current[index] = el;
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
