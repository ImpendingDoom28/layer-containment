import { FC, memo, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Mesh, Sprite, type Group, type Quaternion } from "three";

import {
  COMET_FLIGHT_DURATION_S,
  COMET_IMPACT_DURATION_S,
} from "../../../game/constants/cometReveal";
import { useSimulationClock } from "../../contexts/SimulationClockContext";
import { useReducedMotion } from "../../../app/hooks/useReducedMotion";
import { createRandomStream } from "../../../game/mechanics/randomStream";
import { sampleCometIncoming, animateFlight } from "./cometFlight";
import { animateDebris, makeShardSeeds } from "./cometDebris";
import {
  sharedRockGeometry,
  sharedShardGeometry,
  sharedRingGeometry,
} from "./cometGeometry";
import { useCometMaterials } from "./useCometMaterials";

const FIREBALL_FRACTION = 0.55;
const RIPPLE_RADIUS = 2.1;
const RIPPLE_OPACITY = 0.2;

type CometStrikeFXProps = {
  getStartedAt?: () => number | undefined;
  position: [number, number, number];
  quaternion: Quaternion;
  /** Called once when the comet reaches the surface; receives the simulation
   * time of the impact so the portal reveal can be armed at the strike and
   * the wave system can hold wave 1 until the portal settles. */
  onImpact?: (simTime: number) => void;
  onComplete?: () => void;
  seed?: number;
};

/** Level-load comet strike. Flight and impact animate on the pause-aware
 * simulation clock and the component unmounts itself via `onComplete`. Under
 * `prefers-reduced-motion` the comet flight is skipped; the impact flash +
 * ripple still mark the portal's location. */
export const CometStrikeFX: FC<CometStrikeFXProps> = memo(
  ({ position, quaternion, onImpact, onComplete, seed, getStartedAt }) => {
    const { getSimulationTime } = useSimulationClock();
    const reducedMotion = useReducedMotion();

    const groupRef = useRef<Group>(null);
    const bodyRef = useRef<Mesh>(null);
    const flameCoreRef = useRef<Sprite>(null);
    const flameGlowRef = useRef<Sprite>(null);
    const tailRefs = useRef<(Sprite | null)[]>([]);
    const fireballRef = useRef<Sprite>(null);
    const rippleRef = useRef<Mesh>(null);
    const shardRefs = useRef<(Mesh | null)[]>([]);
    // Strike start time on the pause-aware simulation clock.
    const startTimeRef = useRef<number | null>(null);
    const doneRef = useRef(false);
    // Fires `onImpact` exactly once, at the moment of the strike.
    const impactFiredRef = useRef(false);

    // Sampled once so the whole flight shares one incoming line.
    const { incoming, seeds } = useMemo(() => {
      const random =
        seed === undefined ? Math.random : createRandomStream(seed);
      return {
        incoming: sampleCometIncoming(undefined, random),
        seeds: makeShardSeeds(random),
      };
    }, [seed]);

    // Lie the group flat on the surface; applied imperatively because the
    // group's quaternion is a read-only property.
    useLayoutEffect(() => {
      groupRef.current?.quaternion.copy(quaternion);
    }, [quaternion]);

    const {
      rockMaterial,
      flameCoreMaterial,
      flameGlowMaterial,
      tailMaterials,
      fireballMaterial,
      rippleMaterial,
      shardMaterial,
    } = useCometMaterials();

    // Reset the transform if unmounted mid-flight (scene transition) so no
    // leftover pose leaks into the next scene.
    useEffect(() => {
      const shards = shardRefs.current;
      const tails = tailRefs.current;
      const ripple = rippleRef.current;
      const fireball = fireballRef.current;
      const flameGlow = flameGlowRef.current;
      const flameCore = flameCoreRef.current;
      const body = bodyRef.current;
      return () => {
        if (body) body.visible = false;
        if (flameCore) flameCore.visible = false;
        if (flameGlow) flameGlow.visible = false;
        for (const tail of tails) {
          if (tail) tail.visible = false;
        }
        if (fireball) fireball.visible = false;
        if (ripple) ripple.scale.setScalar(0);
        for (const shard of shards) {
          if (shard) shard.visible = false;
        }
      };
    }, []);

    useFrame((state) => {
      if (doneRef.current) return;
      startTimeRef.current ??= getStartedAt?.() ?? getSimulationTime(state.clock.elapsedTime);
      const elapsed =
        getSimulationTime(state.clock.elapsedTime) - startTimeRef.current;
      if (elapsed < 0) return;

      const flightProgress = Math.min(elapsed / COMET_FLIGHT_DURATION_S, 1);
      const impactElapsed = elapsed - COMET_FLIGHT_DURATION_S;
      const impactProgress =
        impactElapsed < 0
          ? 0
          : Math.min(impactElapsed / COMET_IMPACT_DURATION_S, 1);

      // Reveal the portal before the completion return: a large delta (throttled
      // tab) can jump past the impact window, and onImpact must still fire once
      // or the portal stays hidden. Report the deterministic impact time, not
      // the observing frame's time.
      if (impactElapsed >= 0 && !impactFiredRef.current) {
        impactFiredRef.current = true;
        onImpact?.((startTimeRef.current ?? 0) + COMET_FLIGHT_DURATION_S);
      }

      if (impactProgress >= 1) {
        doneRef.current = true;
        if (bodyRef.current) bodyRef.current.visible = false;
        if (flameCoreRef.current) flameCoreRef.current.visible = false;
        if (flameGlowRef.current) flameGlowRef.current.visible = false;
        for (const tail of tailRefs.current) {
          if (tail) tail.visible = false;
        }
        if (fireballRef.current) fireballRef.current.visible = false;
        if (rippleRef.current) rippleRef.current.scale.setScalar(0);
        rippleMaterial.opacity = 0;
        for (const shard of shardRefs.current) {
          if (shard) shard.visible = false;
        }
        shardMaterial.opacity = 0;
        onComplete?.();
        return;
      }

      animateFlight(
        incoming,
        elapsed,
        flightProgress,
        reducedMotion,
        bodyRef.current,
        flameCoreRef.current,
        flameGlowRef.current,
        tailRefs.current
      );
      // --- Impact ---
      if (impactElapsed >= 0) {
        const fb = Math.min(impactProgress / FIREBALL_FRACTION, 1);
        const fbEase = 1 - (1 - fb) ** 2;
        if (fireballRef.current) {
          fireballRef.current.visible = true;
          fireballRef.current.scale.setScalar(
            0.5 + RIPPLE_RADIUS * 1.4 * fbEase
          );
          fireballMaterial.opacity = (1 - fb) * 0.95;
        }

        const ease = 1 - (1 - impactProgress) ** 3;
        if (rippleRef.current) {
          rippleRef.current.scale.setScalar(
            Math.max(RIPPLE_RADIUS * ease, 1e-4)
          );
          rippleMaterial.opacity = (1 - impactProgress) ** 1.5 * RIPPLE_OPACITY;
        }

        if (!reducedMotion) {
          animateDebris(shardRefs.current, seeds, ease, impactElapsed);
          shardMaterial.opacity =
            impactProgress > 0.7 ? (1 - impactProgress) / 0.3 : 1;
        }
      }
    });

    return (
      <group ref={groupRef} position={position}>
        {/* Comet body */}
        <mesh
          ref={bodyRef}
          geometry={sharedRockGeometry}
          material={rockMaterial}
          visible={false}
          raycast={() => null}
        />

        {/* Flame core + glow at the body's lower tip */}
        <sprite
          ref={flameCoreRef}
          material={flameCoreMaterial}
          visible={false}
          raycast={() => null}
        />
        <sprite
          ref={flameGlowRef}
          material={flameGlowMaterial}
          visible={false}
          raycast={() => null}
        />

        {/* Tail */}
        {tailMaterials.map((material, index) => (
          <sprite
            key={`comet-tail-${index}`}
            ref={(el) => {
              if (el) tailRefs.current[index] = el;
            }}
            material={material}
            visible={false}
            raycast={() => null}
          />
        ))}

        {/* Impact fireball */}
        <sprite
          ref={fireballRef}
          material={fireballMaterial}
          visible={false}
          raycast={() => null}
        />

        {/* Impact ripple */}
        <mesh
          ref={rippleRef}
          geometry={sharedRingGeometry}
          material={rippleMaterial}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={0}
          raycast={() => null}
        />

        {/* Impact debris */}
        {seeds.map((_, index) => (
          <mesh
            key={`comet-shard-${index}`}
            ref={(el) => {
              if (el) shardRefs.current[index] = el;
            }}
            geometry={sharedShardGeometry}
            material={shardMaterial}
            visible={false}
            raycast={() => null}
          />
        ))}
      </group>
    );
  }
);

CometStrikeFX.displayName = "CometStrikeFX";
