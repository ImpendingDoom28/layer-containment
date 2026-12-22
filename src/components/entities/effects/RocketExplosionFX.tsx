import { FC, memo, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  DoubleSide,
  MeshBasicMaterial,
  Quaternion,
  RingGeometry,
  Sprite,
  SpriteMaterial,
  type Group,
  type Mesh,
} from "three";

import { useSimulationClock } from "../../../core/contexts/SimulationClockContext";
import { useReducedMotion } from "../../../core/hooks/useReducedMotion";

const EXPLOSION_DURATION = 0.55;
// The fireball resolves within the first half so the shockwave (the actual
// blast radius) stays the readable part.
const FIREBALL_FRACTION = 0.5;

// Shared unit-radius ring, scaled out per explosion. The wide, low-opacity band
// reads as a soft ripple with the ground showing through.
const sharedRingGeometry = new RingGeometry(0.5, 1, 48);
const RING_OPACITY = 0.1;

// Shared radial-gradient glow. Lazily created so DOM-less (node) tests never
// touch `document`.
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

type RocketExplosionFXProps = {
  position: [number, number, number];
  quaternion: Quaternion;
  radius: number;
  color: string;
  duration?: number;
  onComplete?: () => void;
};

/**
 * The rocket's impact: a fireball plus a ground shockwave whose edge lands
 * exactly on the projectile's `aoeRadius` (the readable area of effect).
 * Animates by mutation on the pause-aware simulation clock; under reduced
 * motion the fireball is skipped.
 */
export const RocketExplosionFX: FC<RocketExplosionFXProps> = memo(
  ({
    position,
    quaternion,
    radius,
    color,
    duration = EXPLOSION_DURATION,
    onComplete,
  }) => {
    const { getSimulationTime } = useSimulationClock();
    const reducedMotion = useReducedMotion();

    const groupRef = useRef<Group>(null);
    const ringRef = useRef<Mesh>(null);
    // Captured on the first frame; the effect freezes with the world on pause.
    const startTimeRef = useRef<number | null>(null);
    const doneRef = useRef(false);

    // Applied imperatively so the value is copied into the group's own
    // quaternion rather than assigned to a read-only property.
    useLayoutEffect(() => {
      groupRef.current?.quaternion.copy(quaternion);
    }, [quaternion]);

    // The material is per explosion (each flash fades on its own timeline).
    const fireballMaterial = useMemo(() => {
      const tint = new Color("#ffffff").lerp(new Color(color), 0.5);
      return new SpriteMaterial({
        map: getGlowTexture(),
        color: tint,
        transparent: true,
        opacity: 0,
        blending: AdditiveBlending,
        depthWrite: false,
      });
    }, [color]);
    const fireball = useMemo(() => {
      const sprite = new Sprite(fireballMaterial);
      sprite.visible = false;
      sprite.scale.setScalar(radius * 0.4);
      return sprite;
    }, [fireballMaterial, radius]);

    // Per-explosion additive material; the geometry is shared.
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
    useLayoutEffect(
      () => () => {
        fireballMaterial.dispose();
        ringMaterial.dispose();
      },
      [fireballMaterial, ringMaterial]
    );

    useFrame((state) => {
      if (doneRef.current) return;
      startTimeRef.current ??= getSimulationTime(state.clock.elapsedTime);
      const elapsed =
        getSimulationTime(state.clock.elapsedTime) - startTimeRef.current;
      const progress = Math.min(elapsed / duration, 1);

      // Quick ease-out swell resolving in the first half.
      const fb = Math.min(progress / FIREBALL_FRACTION, 1);
      const fbEase = 1 - (1 - fb) ** 2;
      const showFireball = !reducedMotion && progress < FIREBALL_FRACTION;
      fireball.visible = showFireball;
      if (showFireball) {
        fireball.scale.setScalar(radius * (0.4 + 0.9 * fbEase));
        fireballMaterial.opacity = (1 - fb) * 0.9;
      }

      // Sweeps out decelerating and dissipates as it spreads.
      const ease = 1 - (1 - progress) ** 3;
      const scale = Math.max(radius * ease, 1e-4);
      const fade = 1 - progress;
      if (ringRef.current) {
        ringRef.current.scale.setScalar(scale);
        ringMaterial.opacity = fade ** 1.5 * RING_OPACITY;
      }

      if (progress >= 1) {
        doneRef.current = true;
        fireball.visible = false;
        ringMaterial.opacity = 0;
        onComplete?.();
      }
    });

    return (
      <group ref={groupRef} position={position}>
        <primitive object={fireball} />
        <mesh
          ref={ringRef}
          geometry={sharedRingGeometry}
          material={ringMaterial}
          rotation={[-Math.PI / 2, 0, 0]}
          // Collapsed until the first frame (no full-size flash on landing).
          scale={0}
          raycast={() => null}
        />
      </group>
    );
  }
);

RocketExplosionFX.displayName = "RocketExplosionFX";
