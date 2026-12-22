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
  Color,
  DoubleSide,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  IcosahedronGeometry,
  RingGeometry,
  type Group,
  type Mesh,
} from "three";

import { useSimulationClock } from "../../../core/contexts/SimulationClockContext";
import { useReducedMotion } from "../../../core/hooks/useReducedMotion";

// Dust burst on a placed tower's impact. `delay` matches the placement drop's
// duration; all mutation is on the pause-aware simulation clock (no React state).
const DUST_DURATION = 0.45;
const RING_RADIUS = 0.75;
const RING_OPACITY = 0.25;
// Inner edge as a fraction of the outer radius (matches the shared geometry).
const RING_INNER_FRACTION = 0.92;
// Randomized per burst so no two placements look alike; shards spawn just outside
// the base radius so the dust reads as ground kicked up, not through the tower.
const SHARD_COUNT = 9;
const SHARD_TRAVEL_MIN = 0.28;
const SHARD_TRAVEL_MAX = 0.62;
const SHARD_RISE_MIN = 0.06;
const SHARD_RISE_MAX = 0.16;
const SHARD_SIZE_MIN = 0.04;
const SHARD_SIZE_MAX = 0.09;
const SHARD_START_OFFSET = 0.25;
const SHARD_SPIN_MIN = 2.5;
const SHARD_SPIN_MAX = 7.5;
const SHARD_TINT_JITTER = 0.16;

// Shared thin-band ring geometry (local XZ plane) for every burst's settling ring.
const sharedRingGeometry = new RingGeometry(0.92, 1, 32);

// Shared geodesic shard geometry; flat shading per material catches the facets.
const sharedShardGeometry = new IcosahedronGeometry(1, 0);

// The dust's material programs compile nowhere else in the scene, so these hidden
// stand-ins keep them mounted for the whole scene: ShaderReadyGate (gl.compileAsync
// walks hidden objects too) compiles them at load instead of stalling the first
// placement's impact frame. Never disposed; colour is irrelevant to the program.
let prewarmRingMaterial: MeshBasicMaterial | null = null;
const getPrewarmRingMaterial = (): MeshBasicMaterial => {
  if (!prewarmRingMaterial) {
    prewarmRingMaterial = new MeshBasicMaterial({
      color: "#808080",
      transparent: true,
      opacity: 0,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
    });
  }
  return prewarmRingMaterial;
};

let prewarmShardMaterial: MeshStandardMaterial | null = null;
const getPrewarmShardMaterial = (): MeshStandardMaterial => {
  if (!prewarmShardMaterial) {
    prewarmShardMaterial = new MeshStandardMaterial({
      color: "#808080",
      roughness: 0.9,
      metalness: 0,
      flatShading: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
  }
  return prewarmShardMaterial;
};

// Hidden group keeping the dust's material programs mounted so they precompile at load.
export const DustBurstPrewarm: FC = () => (
  <group visible={false}>
    <mesh
      geometry={sharedRingGeometry}
      material={getPrewarmRingMaterial()}
      rotation={[-Math.PI / 2, 0, 0]}
      raycast={() => null}
    />
    <mesh
      geometry={sharedShardGeometry}
      material={getPrewarmShardMaterial()}
      raycast={() => null}
    />
  </group>
);

DustBurstPrewarm.displayName = "DustBurstPrewarm";

const rand = (min: number, max: number): number =>
  min + Math.random() * (max - min);

// Rolled once per burst mount (the useMemo is keyed on the stable colour), never
// re-rolled per frame.
type ShardSeed = {
  angle: number;
  travel: number;
  rise: number;
  scale: number;
  spin: number;
  phase: number;
  tint: Color;
};

const makeShardSeeds = (color: string): ShardSeed[] => {
  const base = new Color(color);
  const seeds: ShardSeed[] = [];
  for (let i = 0; i < SHARD_COUNT; i++) {
    // Signed lightness offset (±SHARD_TINT_JITTER) around the dust colour.
    const tintJitter = SHARD_TINT_JITTER * (Math.random() - 0.5) * 2;
    seeds.push({
      // Random direction so the debris scatters rather than forming an even ring.
      angle: rand(0, Math.PI * 2),
      travel: rand(SHARD_TRAVEL_MIN, SHARD_TRAVEL_MAX),
      rise: rand(SHARD_RISE_MIN, SHARD_RISE_MAX),
      scale: rand(SHARD_SIZE_MIN, SHARD_SIZE_MAX),
      spin: rand(SHARD_SPIN_MIN, SHARD_SPIN_MAX),
      phase: rand(0, Math.PI * 2),
      tint: base.clone().offsetHSL(0, 0, tintJitter),
    });
  }
  return seeds;
};

// Fast start, decelerating: debris pops out quickly, then slows as it settles.
const easeOutCubic = (p: number): number => 1 - (1 - p) ** 3;

type DustBurstFXProps = {
  /** World-space point on the planet surface the dust rises from. */
  position: [number, number, number];
  /** Surface normal at the point as a quaternion (group's local +Y). */
  quaternion: Quaternion;
  /** Tints the shards and ring. */
  color: string;
  /** Tower base radius: the ring and shards start just outside it. */
  baseRadius?: number;
  /** Settle duration in seconds, once the burst begins (after the delay). */
  duration?: number;
  /** Seconds to wait (invisible) before the burst begins — timed to the drop's impact. */
  delay?: number;
  onComplete?: () => void;
};

export const DustBurstFX: FC<DustBurstFXProps> = memo(
  ({
    position,
    quaternion,
    color,
    baseRadius = 0.3,
    duration = DUST_DURATION,
    delay = 0,
    onComplete,
  }) => {
    const { getSimulationTime } = useSimulationClock();
    const reducedMotion = useReducedMotion();

    const groupRef = useRef<Group>(null);
    const ringRef = useRef<Mesh>(null);
    const shardRefs = useRef<(Mesh | null)[]>([]);
    const startTimeRef = useRef<number | null>(null);
    const doneRef = useRef(false);

    // Copied imperatively: the prop is a cross-instance object and the group's
    // quaternion is a read-only property.
    useLayoutEffect(() => {
      groupRef.current?.quaternion.copy(quaternion);
    }, [quaternion]);

    const seeds = useMemo(() => makeShardSeeds(color), [color]);

    const ringMaterial = useMemo(
      () =>
        new MeshBasicMaterial({
          color: new Color(color),
          transparent: true,
          opacity: 0,
          blending: AdditiveBlending,
          depthWrite: false,
          side: DoubleSide,
        }),
      [color]
    );

    // Lit: a SpriteMaterial could not pick up the scene's lights (flat "super gray").
    const shardMaterials = useMemo(
      () =>
        seeds.map((seed) =>
          new MeshStandardMaterial({
            color: seed.tint,
            roughness: 0.9,
            metalness: 0,
            flatShading: true,
            transparent: true,
            opacity: 0,
            depthWrite: false,
          })
        ),
      [seeds]
    );

    useLayoutEffect(
      () => () => {
        ringMaterial.dispose();
        for (const material of shardMaterials) material.dispose();
      },
      [ringMaterial, shardMaterials]
    );

    // Reset the pose if unmounted mid-flight so it doesn't leak into the next scene.
    useEffect(() => {
      const ring = ringRef.current;
      const shards = shardRefs.current;
      return () => {
        if (ring) ring.scale.setScalar(0);
        for (const shard of shards) {
          if (shard) shard.visible = false;
        }
      };
    }, []);

    useFrame((state) => {
      if (doneRef.current) return;
      startTimeRef.current ??= getSimulationTime(state.clock.elapsedTime);
      const elapsed =
        getSimulationTime(state.clock.elapsedTime) - startTimeRef.current;

      if (elapsed < delay) return;
      const progress = Math.min((elapsed - delay) / duration, 1);
      const ease = easeOutCubic(progress);

      // The ring's inner edge sits exactly on the base radius, sweeping to a fixed one.
      const ringInnerEdge = baseRadius;
      const ringStart = ringInnerEdge / RING_INNER_FRACTION;
      const ringRadius = ringStart + (RING_RADIUS - ringStart) * ease;
      if (reducedMotion) {
        // Reduced motion: a brief static fade of the ring only.
        if (ringRef.current) {
          ringRef.current.scale.setScalar(Math.max(ringRadius, 1e-4));
          ringMaterial.opacity = (1 - progress) * RING_OPACITY;
        }
      } else {
        if (ringRef.current) {
          ringRef.current.scale.setScalar(Math.max(ringRadius, 1e-4));
          ringMaterial.opacity = (1 - progress) * RING_OPACITY;
        }
        shardRefs.current.forEach((shard, index) => {
          if (!shard) return;
          const seed = seeds[index];
          const radius =
            baseRadius + SHARD_START_OFFSET + ease * seed.travel;
          shard.visible = true;
          shard.position.set(
            Math.cos(seed.angle) * radius,
            ease * seed.rise,
            Math.sin(seed.angle) * radius
          );
          // Per-shard spin, phase-seeded.
          const spinAngle = (elapsed - delay) * seed.spin + seed.phase;
          shard.rotation.set(spinAngle, spinAngle * 0.7, seed.phase);
          // Grows out of the kick, then settles back to a small resting size.
          const grow = 0.5 + 0.8 * ease;
          const size = seed.scale * grow;
          // Non-uniform so each chunk reads as an irregular rock.
          shard.scale.set(size * 1.3, size, size * 0.8);
        });
        // Shards stay opaque in flight and dissipate with the ring at the end.
        for (const material of shardMaterials) {
          material.opacity = progress > 0.85 ? (1 - progress) / 0.15 : 1;
        }
      }

      if (progress >= 1) {
        doneRef.current = true;
        if (ringRef.current) ringRef.current.scale.setScalar(0);
        ringMaterial.opacity = 0;
        for (const material of shardMaterials) material.opacity = 0;
        for (const shard of shardRefs.current) {
          if (shard) shard.visible = false;
        }
        onComplete?.();
      }
    });

    return (
      <group ref={groupRef} position={position}>
        <mesh
          ref={ringRef}
          geometry={sharedRingGeometry}
          material={ringMaterial}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={0}
          raycast={() => null}
        />
        {seeds.map((_, index) => (
          <mesh
            key={`shard-${index}`}
            ref={(el) => {
              shardRefs.current[index] = el;
            }}
            geometry={sharedShardGeometry}
            material={shardMaterials[index]}
            visible={false}
            raycast={() => null}
          />
        ))}
      </group>
    );
  }
);

DustBurstFX.displayName = "DustBurstFX";
