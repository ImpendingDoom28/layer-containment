import { FC, useEffect, useMemo, useRef, memo } from "react";
import { useFrame } from "@react-three/fiber";
import { Color, CylinderGeometry, MeshStandardMaterial, SphereGeometry } from "three";
import type { Group, Mesh, Quaternion } from "three";

import { useSimulationClock } from "../contexts/SimulationClockContext";
import { useReducedMotion } from "../../app/hooks/useReducedMotion";
import { getCssColorValue } from "../../ui/kit/lib/cssUtils";

// Max tint toward orange at Reinforcements tier 3.
const REINFORCEMENT_TINT_MAX = 0.85;
const ORANGE_TINT = new Color("#f59e0b");

// Shared by all 12 particles (identical args, props never mutate per frame).
const PARTICLE_GEOMETRY = new SphereGeometry(0.03, 8, 8);
export const PORTAL_CENTER_HEIGHT = 0.5;

// Constant props: module-level and shared across every portal.
const BASE_DISC_GEOMETRY = new CylinderGeometry(0.45, 0.45, 0.05, 16);
const baseDiscMaterial: MeshStandardMaterial | null =
  typeof document === "undefined"
    ? null
    : new MeshStandardMaterial({
        color: getCssColorValue("scene-gray-700"),
        emissive: getCssColorValue("scene-gray-800"),
        emissiveIntensity: 0.1,
      });

// Comet-reveal window in seconds: the portal grows out of the struck rock over
// this span. Without an entry (showcase) the portal stays at rest.
const ENTRY_DURATION = 1.0;

// Maps the next enemy's body radius to a portal scale; `null` (no upcoming enemy
// or a boss wave) leaves it at the default size.
const getPortalScale = (enemySize: number | null): number =>
  enemySize === null ? 1 : Math.min(Math.max(enemySize * 3 - 0.2, 0.7), 1.35);

/** Reinforcements tier (0-3) → green→orange lerp factor. */
const getReinforcementTint = (tier: number): number =>
  (Math.min(Math.max(tier, 0), 3) / 3) * REINFORCEMENT_TINT_MAX;

type PortalProps = {
  position: [number, number, number];
  pathYaw?: number;
  quaternion?: Quaternion;
  surfaceNormal?: [number, number, number];
  /** Reinforcements tier for the run (0 = none); tints the portal orange. */
  reinforcementsTier?: number;
  /** Next enemy's body radius, or `null` for none/a boss wave (default size). */
  size?: number | null;
  /**
   * Comet reveal: `armed` = comet in flight (portal hidden), `revealed` = struck.
   * `run` is a per-load counter so a restart replays it. `null` = portal at rest.
   */
  entry?: { run: number; phase: "armed" | "revealed" } | null;
};

export const Portal: FC<PortalProps> = memo(
  ({
    position,
    pathYaw = 0,
    quaternion,
    surfaceNormal,
    reinforcementsTier = 0,
    size = null,
    entry,
  }) => {
    const outerRingRef = useRef<Mesh>(null);
    const middleRingRef = useRef<Mesh>(null);
    const innerRingRef = useRef<Mesh>(null);
    const portalCoreRef = useRef<Mesh>(null);
    // Pre-filled so all 12 particles mount on the first render — mapping over a
    // ref a post-commit effect fills produced 0 of them (no re-render happens).
    const particlesRef = useRef<(Mesh | null)[]>(
      Array.from({ length: 12 }, () => null)
    );
    const groupRef = useRef<Group>(null);
    const indicatorRefs = useRef<(Mesh | null)[]>([]);
    const animTimeRef = useRef(0);
    // Separate pause-aware clock for the entrance; held at 0 while `armed`.
    // Kept apart from `animTime` so the clamped reveal can settle without stalling
    // the idle animation.
    const entryTimeRef = useRef(0);
    const lastRunRef = useRef(-1);
    // Accumulated per-ring angles: integrating `dt * currentSpeed` keeps the angle
    // monotonic — `time * speed` jumps backwards as `idleBlend` shrinks the speed.
    const outerRingAngleRef = useRef(0);
    const middleRingAngleRef = useRef(0);
    const innerRingAngleRef = useRef(0);
    // Smoothed toward `getPortalScale`'s target so the portal eases, not snaps.
    const sizeScaleRef = useRef(1);

    // Pause-aware clock: the portal freezes into stillness while paused.
    const { getTimeScale } = useSimulationClock();
    const reducedMotion = useReducedMotion();

    useFrame((_, delta) => {
      const dt = delta * getTimeScale();
      animTimeRef.current += dt;
      const time = animTimeRef.current;

      // A bumped `run` re-arms the reveal from zero.
      if (entry) {
        if (lastRunRef.current !== entry.run) {
          lastRunRef.current = entry.run;
          entryTimeRef.current = 0;
        }
        if (entry.phase === "revealed") {
          entryTimeRef.current += dt;
        }
      } else {
        lastRunRef.current = -1;
      }
      const armed = entry?.phase === "armed";
      // Reveal progress, eased out.
      const entryProgress = Math.min(entryTimeRef.current / ENTRY_DURATION, 1);
      const entryEase =
        entry && !armed
          ? reducedMotion
            ? 1
            : 1 - (1 - entryProgress) ** 3
          : 1;
      // Idle animation fades in over the reveal: calm right after the strike,
      // perpetual motion afterward.
      const idleBlend =
        entry && !armed && !reducedMotion
          ? Math.max(0, Math.min((entryTimeRef.current - ENTRY_DURATION) / 0.6, 1))
          : 1;

      // Spin-up speed eases into the idle speed as `idleBlend` rises.
      const outerSpeed = 0.8 * idleBlend + 2.4 * (1 - idleBlend);
      const middleSpeed = 1.2 * idleBlend + 3.2 * (1 - idleBlend);
      const innerSpeed = 1.5 * idleBlend + 4.0 * (1 - idleBlend);
      outerRingAngleRef.current += dt * outerSpeed;
      middleRingAngleRef.current += dt * middleSpeed;
      innerRingAngleRef.current += dt * innerSpeed;
      if (outerRingRef.current)
        outerRingRef.current.rotation.y = outerRingAngleRef.current;
      if (middleRingRef.current)
        middleRingRef.current.rotation.y = -middleRingAngleRef.current;
      if (innerRingRef.current)
        innerRingRef.current.rotation.y = innerRingAngleRef.current;

      if (portalCoreRef.current) {
        const pulse = Math.sin(time * 2) * 0.1 * idleBlend + 1;
        portalCoreRef.current.scale.set(
          pulse * (0.4 + 0.6 * entryEase),
          pulse * (0.4 + 0.6 * entryEase),
          pulse * (0.4 + 0.6 * entryEase)
        );
        const material = portalCoreRef.current
          .material as MeshStandardMaterial;
        material.emissiveIntensity =
          (0.3 + Math.sin(time * 3) * 0.2 * idleBlend) *
          (0.35 + 0.65 * entryEase);
      }

      particlesRef.current.forEach((particle, index) => {
        if (!particle) return;
        const angle =
          (index / particlesRef.current.length) * Math.PI * 2 + time;
        const radius =
          (0.4 + Math.sin(time * 2 + index) * 0.1 * idleBlend) *
          (0.4 + 0.6 * entryEase);
        particle.position.x = Math.cos(angle) * radius;
        particle.position.z = Math.sin(angle) * radius;
        particle.position.y =
          Math.sin(time * 1.5 + index * 0.5) * 0.2 * idleBlend * entryEase;

        particle.rotation.y = time * 2 + index;
        particle.rotation.x = time * 1.5;
      });

      // Reinforcements tier rings pulse outward from the core.
      for (let i = 0; i < indicatorRefs.current.length; i++) {
        const indicator = indicatorRefs.current[i];
        if (!indicator) continue;
        const phase = ((time * 1.6 - i * 0.35) % 1 + 1) % 1;
        const scale = (0.5 + phase * 0.45) * (0.4 + 0.6 * entryEase);
        indicator.scale.setScalar(scale);
        (indicator.material as MeshStandardMaterial).opacity =
          0.5 * (1 - phase) * entryEase;
      }

      if (groupRef.current) {
        // Hidden while the comet is in flight (the rock isn't struck yet).
        groupRef.current.visible = !armed;
        const idlePulse = Math.sin(time * 1.2) * 0.05 * idleBlend;
        const rise = 0.4 + 0.6 * entryEase;
        const lift = idlePulse + (rise - 1) * 0.8;
        if (surfaceNormal) {
          const [nx, ny, nz] = surfaceNormal;
          groupRef.current.position.set(
            position[0] + nx * lift,
            position[1] + ny * lift,
            position[2] + nz * lift
          );
        } else {
          groupRef.current.position.y = position[1] + lift;
        }
        // Vertical scale eases from flattened to *exactly* full, so a settled
        // portal is an un-squished ring rather than a squashed one.
        const squish = 0.15 + 0.85 * entryEase;
        // Step derives from `dt` (pause-aware), so the easing is frame-rate
        // independent and freezes on pause.
        const sizeTarget = getPortalScale(size);
        if (dt > 0) {
          sizeScaleRef.current +=
            (sizeTarget - sizeScaleRef.current) * Math.min(1, dt * 6);
          if (Math.abs(sizeScaleRef.current - sizeTarget) < 0.001) {
            sizeScaleRef.current = sizeTarget;
          }
        }
        const scaledRise = rise * sizeScaleRef.current;
        // Uniform across all three axes so the ring stays a circle — scaling X/Z
        // alone would turn it into an ellipse.
        groupRef.current.scale.set(
          scaledRise,
          Math.max(squish, 1e-3) * sizeScaleRef.current,
          scaledRise
        );
      }
    });

    const reinforcementTier = Math.min(Math.max(reinforcementsTier, 0), 3);
    const tint = getReinforcementTint(reinforcementTier);

    // Base colour stays on the green scene identity; only the emissive lerps toward
    // orange with the tier, so the cached base materials are never churned.
    const portalColor = getCssColorValue("scene-portal");
    const portalGlow = useMemo(
      () => new Color(getCssColorValue("scene-portal-glow")).lerp(ORANGE_TINT, tint),
      [tint]
    );

    // Per-portal because the glow tracks the reinforcements tier.
    const particleMaterial = useMemo(
      () =>
        new MeshStandardMaterial({
          color: portalColor,
          emissive: portalGlow,
          emissiveIntensity: 1,
          transparent: true,
          opacity: 0.8,
        }),
      [portalColor, portalGlow]
    );

    useEffect(() => {
      return () => {
        particleMaterial.dispose();
      };
    }, [particleMaterial]);

    return (
      <group
        ref={groupRef}
        position={position}
        // Also hidden on the first render, so the portal never flashes before the
        // first `useFrame` hides it.
        visible={!(entry && entry.phase === "armed")}
        {...(quaternion
          ? { quaternion }
          : { rotation: [0, pathYaw + Math.PI / 2, 0] as [number, number, number] })}
      >
        <mesh ref={outerRingRef}>
          <torusGeometry args={[0.4, 0.04, 16, 32]} />
          <meshStandardMaterial
            color={portalColor}
            emissive={portalGlow}
            emissiveIntensity={0.6}
            transparent
            opacity={0.8}
          />
        </mesh>

        <mesh ref={middleRingRef}>
          <torusGeometry args={[0.3, 0.03, 16, 32]} />
          <meshStandardMaterial
            color={portalColor}
            emissive={portalGlow}
            emissiveIntensity={0.5}
            transparent
            opacity={0.7}
          />
        </mesh>

        <mesh ref={innerRingRef}>
          <torusGeometry args={[0.2, 0.02, 16, 32]} />
          <meshStandardMaterial
            color={portalColor}
            emissive={portalGlow}
            emissiveIntensity={0.7}
            transparent
            opacity={0.9}
          />
        </mesh>

        <mesh ref={portalCoreRef} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.15, 0.15, 0.05, 32]} />
          <meshStandardMaterial
            color={portalColor}
            emissive={portalGlow}
            emissiveIntensity={0.3}
            transparent
            opacity={0.6}
          />
        </mesh>

        {particlesRef.current.map((_, index) => (
          <mesh
            key={`portal-particle-${index}`}
            ref={(el) => {
              if (el) particlesRef.current[index] = el;
            }}
            geometry={PARTICLE_GEOMETRY}
            material={particleMaterial}
          />
        ))}

        {reinforcementTier > 0 &&
          Array.from({ length: reinforcementTier }, (_, index) => (
            <mesh
              key={`reinforcement-tier-${index}`}
              ref={(el) => {
                if (el) indicatorRefs.current[index] = el;
              }}
              position={[0, 0.06, 0]}
            >
              <torusGeometry args={[0.52, 0.02, 8, 40]} />
              <meshStandardMaterial
                color={portalGlow}
                emissive={portalGlow}
                emissiveIntensity={1}
                transparent
                opacity={0.4}
                depthWrite={false}
              />
            </mesh>
          ))}

        {baseDiscMaterial && (
          <mesh
            position={[0, -0.05, 0]}
            rotation={[-Math.PI / 2, 0, 0]}
            geometry={BASE_DISC_GEOMETRY}
            material={baseDiscMaterial}
          />
        )}
      </group>
    );
  },
  (prevProps, nextProps) => {
    return (
      prevProps.position[0] === nextProps.position[0] &&
      prevProps.position[1] === nextProps.position[1] &&
      prevProps.position[2] === nextProps.position[2] &&
      (prevProps.pathYaw ?? 0) === (nextProps.pathYaw ?? 0) &&
      prevProps.quaternion === nextProps.quaternion &&
      prevProps.surfaceNormal === nextProps.surfaceNormal &&
      prevProps.reinforcementsTier === nextProps.reinforcementsTier &&
      prevProps.size === nextProps.size &&
      prevProps.entry?.run === nextProps.entry?.run &&
      prevProps.entry?.phase === nextProps.entry?.phase
    );
  }
);

Portal.displayName = "Portal";
