import {
  FC,
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  DoubleSide,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  RingGeometry,
  Sprite,
  SpriteMaterial,
  Vector3,
  type Group,
  type Quaternion,
} from "three";

import {
  COMET_FLIGHT_DURATION_S,
  COMET_IMPACT_DURATION_S,
} from "../../../constants/cometReveal";
import { useSimulationClock } from "../../../core/contexts/SimulationClockContext";
import { useReducedMotion } from "../../../core/hooks/useReducedMotion";

// Start distance off the surface: long enough to read as a streak, short
// enough to land in ~1s.
const COMET_START_DISTANCE = 26;
// Incoming direction in the impact's local frame (+Y = surface normal): a
// steep dive with a random bearing per strike.
const COMET_DIVE_MIN = 0.35;
const COMET_DIVE_MAX = 0.6;

export const sampleCometIncoming = (out = new Vector3()): Vector3 => {
  const up = COMET_DIVE_MIN + Math.random() * (COMET_DIVE_MAX - COMET_DIVE_MIN);
  const horizontal = Math.sqrt(1 - up * up);
  const bearing = Math.random() * Math.PI * 2;
  return out.set(
    Math.cos(bearing) * horizontal,
    up,
    Math.sin(bearing) * horizontal
  );
};

// Tail: a row of additive glow sprites trailing the body.
const TAIL_SEGMENTS = 5;
const TAIL_SPACING = 0.95;
const TAIL_BASE_SCALE = 0.42;
const TAIL_BASE_OPACITY = 0.5;
// Impact flash: an additive fireball plus a faint ground ripple.
const FIREBALL_FRACTION = 0.55;
const RIPPLE_RADIUS = 2.1;
const RIPPLE_OPACITY = 0.2;
// Comet body: a low-poly geodesic with per-vertex jitter.
const COMET_BODY_RADIUS = 0.5;
// Flame at the body's leading (lower) tip: a core plus a warm glow.
const FLAME_CORE_SCALE = 0.4;
const FLAME_GLOW_SCALE = 0.8;
const COMET_TRAIL_COLOR = new Color("#8be9fd");
const FLAME_CORE_COLOR = new Color("#fff3c4");
const FLAME_GLOW_COLOR = new Color("#ff8c3a");
const ROCK_COLOR = new Color("#6f6a61");
const ROCK_LIT_COLOR = new Color("#a89c8c");
const IMPACT_COLOR = new Color("#ffd9a0");

// Shared radial-gradient glow. Lazily created so importing in a DOM-less
// (node) test environment never touches `document`.
let glowTexture: CanvasTexture | null = null;
const getGlowTexture = (): CanvasTexture | null => {
  if (glowTexture) return glowTexture;
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.3, "rgba(255,255,255,0.7)");
  gradient.addColorStop(0.7, "rgba(255,255,255,0.22)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  glowTexture = new CanvasTexture(canvas);
  return glowTexture;
};

// Shared thin-band ring geometry for the impact ripple.
const sharedRingGeometry = new RingGeometry(0.92, 1, 32);

// Shared low-poly shard geometry for the impact debris.
const sharedShardGeometry = new IcosahedronGeometry(1, 0);

// Shared comet-body geometry: a geodesic with deterministic per-vertex jitter
// (stable across strikes, test-friendly).
const makeRockGeometry = (): IcosahedronGeometry => {
  const geometry = new IcosahedronGeometry(1, 1);
  const position = geometry.attributes["position"];
  for (let i = 0; i < position.count; i += 1) {
    const jitter =
      0.8 +
      0.4 *
        Math.abs(
          Math.sin(
            position.getX(i) * 7.1 + position.getY(i) * 5.3 + position.getZ(i) * 9.7
          )
        );
    position.setXYZ(
      i,
      position.getX(i) * jitter,
      position.getY(i) * jitter,
      position.getZ(i) * jitter
    );
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
};
const sharedRockGeometry = makeRockGeometry();

const SHARD_COUNT = 7;
const SHARD_TRAVEL_MIN = 0.5;
const SHARD_TRAVEL_MAX = 1.3;
const SHARD_RISE_MIN = 0.16;
const SHARD_RISE_MAX = 0.45;
const SHARD_SIZE_MIN = 0.07;
const SHARD_SIZE_MAX = 0.16;

const rand = (min: number, max: number): number =>
  min + Math.random() * (max - min);

type ShardSeed = {
  angle: number;
  travel: number;
  rise: number;
  scale: number;
  spin: number;
  phase: number;
};

const makeShardSeeds = (): ShardSeed[] =>
  Array.from({ length: SHARD_COUNT }, () => ({
    angle: rand(0, Math.PI * 2),
    travel: rand(SHARD_TRAVEL_MIN, SHARD_TRAVEL_MAX),
    rise: rand(SHARD_RISE_MIN, SHARD_RISE_MAX),
    scale: rand(SHARD_SIZE_MIN, SHARD_SIZE_MAX),
    spin: rand(3, 8),
    phase: rand(0, Math.PI * 2),
  }));

type CometStrikeFXProps = {
  position: [number, number, number];
  quaternion: Quaternion;
  /** Called once when the comet reaches the surface; receives the simulation
   * time of the impact so the portal reveal can be armed at the strike and
   * the wave system can hold wave 1 until the portal settles. */
  onImpact?: (simTime: number) => void;
  onComplete?: () => void;
};

/** Level-load comet strike. Flight and impact animate on the pause-aware
 * simulation clock and the component unmounts itself via `onComplete`. Under
 * `prefers-reduced-motion` the comet flight is skipped; the impact flash +
 * ripple still mark the portal's location. */
export const CometStrikeFX: FC<CometStrikeFXProps> = memo(
  ({ position, quaternion, onImpact, onComplete }) => {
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
    const incoming = useMemo(() => sampleCometIncoming(), []);

    // Lie the group flat on the surface; applied imperatively because the
    // group's quaternion is a read-only property.
    useLayoutEffect(() => {
      groupRef.current?.quaternion.copy(quaternion);
    }, [quaternion]);

    // The rocky body: darker base color so lit faces read as facets.
    const rockMaterial = useMemo(
      () =>
        new MeshStandardMaterial({
          color: ROCK_COLOR,
          emissive: ROCK_LIT_COLOR,
          emissiveIntensity: 0.06,
          roughness: 0.95,
          metalness: 0,
          flatShading: true,
        }),
      []
    );

    // Flame core/glow: per-strike materials so they can flicker independently.
    const flameCoreMaterial = useMemo(
      () =>
        new SpriteMaterial({
          map: getGlowTexture(),
          color: FLAME_CORE_COLOR,
          transparent: true,
          opacity: 0,
          blending: AdditiveBlending,
          depthWrite: false,
        }),
      []
    );
    const flameGlowMaterial = useMemo(
      () =>
        new SpriteMaterial({
          map: getGlowTexture(),
          color: FLAME_GLOW_COLOR,
          transparent: true,
          opacity: 0,
          blending: AdditiveBlending,
          depthWrite: false,
        }),
      []
    );

    // Tail materials are per-strike; the texture is shared.
    const tailMaterials = useMemo(
      () =>
        Array.from(
          { length: TAIL_SEGMENTS },
          () =>
            new SpriteMaterial({
              map: getGlowTexture(),
              color: COMET_TRAIL_COLOR,
              transparent: true,
              opacity: 0,
              blending: AdditiveBlending,
              depthWrite: false,
            })
        ),
      []
    );

    // Impact fireball: the shared radial glow, tinted warm.
    const fireballMaterial = useMemo(
      () =>
        new SpriteMaterial({
          map: getGlowTexture(),
          color: IMPACT_COLOR,
          transparent: true,
          opacity: 0,
          blending: AdditiveBlending,
          depthWrite: false,
        }),
      []
    );

    // Impact ripple: per-strike material; shared geometry.
    const rippleMaterial = useMemo(
      () =>
        new MeshBasicMaterial({
          color: IMPACT_COLOR,
          transparent: true,
          opacity: 0,
          blending: AdditiveBlending,
          depthWrite: false,
          side: DoubleSide,
        }),
      []
    );

    // Debris: one shared material — all shards fade on the same timeline.
    const shardMaterial = useMemo(
      () =>
        new MeshStandardMaterial({
          color: new Color("#8a7f72"),
          roughness: 0.9,
          metalness: 0,
          flatShading: true,
          transparent: true,
          opacity: 0,
          depthWrite: false,
        }),
      []
    );
    const seeds = useMemo(() => makeShardSeeds(), []);

    useLayoutEffect(
      () => () => {
        rockMaterial.dispose();
        flameCoreMaterial.dispose();
        flameGlowMaterial.dispose();
        for (const material of tailMaterials) material.dispose();
        fireballMaterial.dispose();
        rippleMaterial.dispose();
        shardMaterial.dispose();
      },
      [
        rockMaterial,
        flameCoreMaterial,
        flameGlowMaterial,
        tailMaterials,
        fireballMaterial,
        rippleMaterial,
        shardMaterial,
      ]
    );

    // Reset the transform if unmounted mid-flight (scene transition) so no
    // leftover pose leaks into the next scene.
    useEffect(() => {
      return () => {
        if (bodyRef.current) bodyRef.current.visible = false;
        if (flameCoreRef.current) flameCoreRef.current.visible = false;
        if (flameGlowRef.current) flameGlowRef.current.visible = false;
        for (const tail of tailRefs.current) {
          if (tail) tail.visible = false;
        }
        if (fireballRef.current) fireballRef.current.visible = false;
        if (rippleRef.current) rippleRef.current.scale.setScalar(0);
        for (const shard of shardRefs.current) {
          if (shard) shard.visible = false;
        }
      };
    }, []);

    useFrame((state) => {
      if (doneRef.current) return;
      startTimeRef.current ??= getSimulationTime(state.clock.elapsedTime);
      const elapsed =
        getSimulationTime(state.clock.elapsedTime) - startTimeRef.current;
      if (elapsed < 0) return;

      const flightProgress = Math.min(
        elapsed / COMET_FLIGHT_DURATION_S,
        1
      );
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

      // --- Flight ---
      const body = bodyRef.current;
      const core = flameCoreRef.current;
      const glow = flameGlowRef.current;
      if (!reducedMotion) {
        if (flightProgress < 1) {
          // Eases in (accelerates); at flightProgress 1 it is at the impact
          // point. The flame burns at the leading tip, tail streams from the rear.
          const ease = flightProgress ** 1.8;
          const distance = COMET_START_DISTANCE * (1 - ease);
          if (body) {
            body.visible = true;
            body.position.set(
              incoming.x * distance,
              incoming.y * distance,
              incoming.z * distance
            );
            // Steady tumble so facets catch the light.
            body.rotation.set(
              elapsed * 0.5,
              elapsed * 0.8,
              elapsed * 0.3
            );
            body.scale.setScalar(COMET_BODY_RADIUS);
          }
          const flicker = 0.85 + 0.15 * Math.sin(elapsed * 22);
          // Flame burns at the lower tip, flickering as it falls.
          if (core) {
            core.visible = true;
            core.position.set(
              incoming.x * (distance - COMET_BODY_RADIUS * 0.9),
              incoming.y * (distance - COMET_BODY_RADIUS * 0.9),
              incoming.z * (distance - COMET_BODY_RADIUS * 0.9)
            );
            core.scale.setScalar(FLAME_CORE_SCALE * flicker);
            flameCoreMaterial.opacity = 1;
          }
          if (glow) {
            glow.visible = true;
            glow.position.set(
              incoming.x * (distance - COMET_BODY_RADIUS * 0.6),
              incoming.y * (distance - COMET_BODY_RADIUS * 0.6),
              incoming.z * (distance - COMET_BODY_RADIUS * 0.6)
            );
            glow.scale.setScalar(FLAME_GLOW_SCALE * flicker);
            flameGlowMaterial.opacity = 0.7 * flicker;
          }
          // Tail streams from the rock's rear: each segment sits a spacing
          // behind the previous, shrinking and fading.
          tailRefs.current.forEach((tail, index) => {
            if (!tail) return;
            const offset = COMET_BODY_RADIUS + (index + 1) * TAIL_SPACING;
            tail.visible = true;
            tail.position.set(
              incoming.x * (distance + offset),
              incoming.y * (distance + offset),
              incoming.z * (distance + offset)
            );
            const fade = (TAIL_SEGMENTS - index) / TAIL_SEGMENTS;
            tail.scale.setScalar(
              TAIL_BASE_SCALE * 1.4 * fade * (0.7 + 0.3 * flightProgress)
            );
            tailMaterials[index].opacity =
              TAIL_BASE_OPACITY * 1.3 * fade * (0.4 + 0.6 * flightProgress);
          });
        } else {
          // The instant of impact: the rock holds at the surface, flame and
          // tail are cut off.
          if (body) {
            body.visible = true;
            body.position.set(0, 0, 0);
            body.scale.setScalar(COMET_BODY_RADIUS);
          }
          if (core) core.visible = false;
          if (glow) glow.visible = false;
          for (const tail of tailRefs.current) {
            if (tail) tail.visible = false;
          }
        }
      } else {
        // Reduced motion: no comet flight.
        if (body) body.visible = false;
        if (core) core.visible = false;
        if (glow) glow.visible = false;
        for (const tail of tailRefs.current) {
          if (tail) tail.visible = false;
        }
      }

      // --- Impact ---
      if (impactElapsed >= 0) {
        const fb = Math.min(impactProgress / FIREBALL_FRACTION, 1);
        const fbEase = 1 - (1 - fb) ** 2;
        if (fireballRef.current) {
          fireballRef.current.visible = true;
          fireballRef.current.scale.setScalar(0.5 + RIPPLE_RADIUS * 1.4 * fbEase);
          fireballMaterial.opacity = (1 - fb) * 0.95;
        }

        const ease = 1 - (1 - impactProgress) ** 3;
        if (rippleRef.current) {
          rippleRef.current.scale.setScalar(Math.max(RIPPLE_RADIUS * ease, 1e-4));
          rippleMaterial.opacity =
            (1 - impactProgress) ** 1.5 * RIPPLE_OPACITY;
        }

        if (!reducedMotion) {
          shardRefs.current.forEach((shard, index) => {
            if (!shard) return;
            const seed = seeds[index];
            const radius = 0.25 + ease * seed.travel;
            shard.visible = true;
            shard.position.set(
              Math.cos(seed.angle) * radius,
              ease * seed.rise,
              Math.sin(seed.angle) * radius
            );
            const spinAngle = impactElapsed * seed.spin + seed.phase;
            shard.rotation.set(spinAngle, spinAngle * 0.7, seed.phase);
            const grow = 0.5 + 0.8 * ease;
            const size = seed.scale * grow;
            shard.scale.set(size * 1.3, size, size * 0.8);
          });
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
        <sprite ref={fireballRef} material={fireballMaterial} visible={false} raycast={() => null} />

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
