import { FC, memo, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  Color,
  DoubleSide,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  type Group,
} from "three";

import { useReducedMotion } from "../../../app/hooks/useReducedMotion";
import { getCssColorValue } from "../../../ui/kit/lib/cssUtils";

const X_EFFECT_DURATION = 0.5;
// The plane spans a little over one tile without touching neighbours.
const PLANE_RADIUS_FRACTION = 1.3;
// The X's two diagonal strokes span this fraction of a tile.
const X_SPAN_FRACTION = 0.5;
// Stroke width as a fraction of the X span.
const X_STROKE_FRACTION = 0.22;
// Peak opacity (additive-blended, so ~1 reads as a bright red).
const X_OPACITY = 0.95;
// Fade-in/out fractions; a steady fully-visible X holds in between.
const X_FADE_IN_END = 0.15;
const X_FADE_OUT_START = 0.55;
// Reduced motion: the static pose is held this long before fading out.
const REDUCED_MOTION_HOLD_SEC = 0.8;

const VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// A unit disc in local space; the X is two diagonal capsules faded by `uProgress`.
const FRAGMENT_SHADER = /* glsl */ `
uniform float uProgress;
uniform float uRadius;
uniform float uSpan;
uniform float uStroke;
uniform vec3 uColor;
uniform float uOpacity;

varying vec2 vUv;

float sdSegment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}

void main() {
  // Local plane units: [-1, 1] across the plane (|p| * uRadius in world).
  vec2 p = (vUv - 0.5) * 2.0;

  vec2 w = p * uRadius;
  float a = uSpan * 0.5;
  float d1 = sdSegment(w, vec2(-a, -a), vec2(a, a));
  float d2 = sdSegment(w, vec2(-a, a), vec2(a, -a));
  float xMask = 1.0 - smoothstep(uStroke * 0.4, uStroke * 0.6, min(d1, d2));

  float fadeIn = smoothstep(0.0, ${X_FADE_IN_END}, uProgress);
  float fadeOut = 1.0 - smoothstep(${X_FADE_OUT_START}, 1.0, uProgress);
  float alpha = xMask * min(fadeIn, fadeOut) * ${X_OPACITY} * uOpacity;
  if (alpha < 0.003) discard;
  gl_FragColor = vec4(uColor, alpha);
}
`;

const getRippleColor = (): string => {
  if (typeof document === "undefined") return "#ef4444";
  // Fall back to the hard-coded red when the style hasn't been applied (tests).
  return getCssColorValue("scene-hp-low") || "#ef4444";
};

type DeniedPlacementRippleFXProps = {
  /** World-space point over the blocked tile. */
  position: [number, number, number];
  /** Grid-aligned surface pose of the tile. */
  quaternion: Quaternion;
  /** Tile size in world units (reference scale). */
  tileSize: number;
  onComplete?: () => void;
};

/** One-shot red "X" on a denied tower placement, animated on the wall clock so it plays out even while paused. */
export const DeniedPlacementRippleFX: FC<DeniedPlacementRippleFXProps> = memo(
  ({ position, quaternion, tileSize, onComplete }) => {
    const reducedMotion = useReducedMotion();

    const groupRef = useRef<Group>(null);
    const startTimeRef = useRef<number | null>(null);
    const doneRef = useRef(false);

    const radius = tileSize * PLANE_RADIUS_FRACTION;
    const span = tileSize * X_SPAN_FRACTION;
    const stroke = span * X_STROKE_FRACTION;

    useLayoutEffect(() => {
      groupRef.current?.quaternion.copy(quaternion);
    }, [quaternion]);

    const geometry = useMemo(() => new PlaneGeometry(2 * radius, 2 * radius), [
      radius,
    ]);
    const material = useMemo(() => {
      return new ShaderMaterial({
        vertexShader: VERTEX_SHADER,
        fragmentShader: FRAGMENT_SHADER,
        uniforms: {
          uProgress: { value: 0 },
          uRadius: { value: radius },
          uSpan: { value: span },
          uStroke: { value: stroke },
          uColor: { value: new Color(getRippleColor()) },
          uOpacity: { value: 0 },
        },
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
        side: DoubleSide,
      });
    }, [radius, span, stroke]);

    useLayoutEffect(
      () => () => {
        geometry.dispose();
        material.dispose();
      },
      [geometry, material]
    );

    useFrame((state) => {
      if (doneRef.current) return;
      // Wall clock, not the sim clock: the X must play out even while paused.
      const now = state.clock.elapsedTime;

      startTimeRef.current ??= now;
      const elapsed = now - startTimeRef.current;

      if (reducedMotion) {
        // Static pose: held, then fades out and finishes.
        material.uniforms["uProgress"].value = 0.45;
        if (elapsed < REDUCED_MOTION_HOLD_SEC) {
          material.uniforms["uOpacity"].value = 1;
          return;
        }
        material.uniforms["uOpacity"].value = 0;
        doneRef.current = true;
        onComplete?.();
        return;
      }

      const progress = Math.min(elapsed / X_EFFECT_DURATION, 1);

      material.uniforms["uProgress"].value = progress;
      material.uniforms["uOpacity"].value = 1;

      if (progress >= 1) {
        doneRef.current = true;
        material.uniforms["uOpacity"].value = 0;
        onComplete?.();
      }
    });

    return (
      <group ref={groupRef} position={position}>
        <mesh
          geometry={geometry}
          material={material}
          raycast={() => null}
          renderOrder={1}
        />
      </group>
    );
  }
);

DeniedPlacementRippleFX.displayName = "DeniedPlacementRippleFX";
