import { FC, useEffect, useRef } from "react";

import { useFrame } from "@react-three/fiber";
import {
  BufferGeometry,
  Float32BufferAttribute,
  Matrix4,
  Mesh,
  ShaderMaterial,
  Vector3,
} from "three";

import { getEffectiveTowerCombatStats } from "../../../game/mechanics/relayBuffs";
import {
  tileSizeSelector,
  towerTypesSelector,
  useGameStore,
} from "../../../app/stores/useGameStore";
import { useLevelStatics } from "../../../app/hooks/useLevelStatics";
import { useSelectedTower } from "../../../app/hooks/useSelectedTower";
import { useTowerSnapshots } from "../../../app/hooks/useTowerSnapshots";
import { useWorld } from "koota/react";
import { IsSelectedTower, IsTower } from "../../../game/ecs/traits/tower";
import {
  flatFieldToSphereSurface,
  getPlanetRadius,
} from "../../../game/level/planetSurfaceMapping";
import { useReducedMotion } from "../../../app/hooks/useReducedMotion";

// A single fullscreen triangle (clip space): the camera's transform is
// irrelevant — it always fills the screen.
const FULLSCREEN_TRIANGLE_POSITIONS = [-1, -1, 0, 3, -1, 0, -1, 3, 0] as const;

// Kept low so the board is gently dimmed, not blacked out.
const DIM_STRENGTH = 0.35;
// Exponential fade rate (1/s) for the dim in/out.
const FADE_RATE = 8;
const FADE_EPSILON = 0.002;

const VERTEX_SHADER = /* glsl */ `
  varying vec2 vNdc;
  void main() {
    // The attribute is already a clip-space position (w = 1).
    vNdc = position.xy;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// Reconstructs the world-space ray through the fragment and tests it against
// the selected tower's range disc (center + normal + radius).
const FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  varying vec2 vNdc;

  uniform mat4 uInvProjection;
  uniform mat4 uViewToWorld;
  uniform vec3 uCenter;
  uniform vec3 uNormal;
  uniform float uRadius;
  uniform float uSoftness;
  uniform float uStrength;
  uniform float uFade;

  void main() {
    if (uFade <= 0.001) {
      discard;
    }

    // Camera ray through this fragment (world space).
    vec4 viewNear = uInvProjection * vec4(vNdc.x, vNdc.y, -1.0, 1.0);
    vec4 viewFar = uInvProjection * vec4(vNdc.x, vNdc.y, 1.0, 1.0);
    vec3 dirView = viewFar.xyz / viewFar.w - viewNear.xyz / viewNear.w;
    vec3 dir = normalize((uViewToWorld * vec4(dirView, 0.0)).xyz);

    // Intersect the ray with the disc's plane.
    float denom = dot(dir, uNormal);
    float alpha;
    if (abs(denom) > 1e-6) {
      float t = dot(uCenter - cameraPosition, uNormal) / denom;
      if (t > 0.0) {
        vec3 hit = cameraPosition + dir * t;
        float d = distance(hit, uCenter);
        // Soft edge centered on the disc boundary.
        float e = clamp((uRadius - d) / max(uSoftness, 1e-6) + 0.5, 0.0, 1.0);
        float mask = e * e * (3.0 - 2.0 * e);
        alpha = uStrength * (1.0 - mask) * uFade;
      } else {
        // Plane behind the camera: out of range.
        alpha = uStrength * uFade;
      }
    } else {
      // Ray parallel to the plane: out of range.
      alpha = uStrength * uFade;
    }

    gl_FragColor = vec4(0.0, 0.0, 0.0, alpha);
  }
`;

// One geometry + ShaderMaterial pair for the whole session; never disposed.
type FocusDimShared = { geometry: BufferGeometry; material: ShaderMaterial };
let focusDimShared: FocusDimShared | null = null;

const getFocusDimShared = (): FocusDimShared => {
  if (!focusDimShared) {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      "position",
      new Float32BufferAttribute(FULLSCREEN_TRIANGLE_POSITIONS, 3)
    );
    const material = new ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uInvProjection: { value: new Matrix4() },
        uViewToWorld: { value: new Matrix4() },
        uCenter: { value: new Vector3() },
        uNormal: { value: new Vector3(0, 1, 0) },
        uRadius: { value: 0 },
        uSoftness: { value: 0.5 },
        uStrength: { value: DIM_STRENGTH },
        uFade: { value: 0 },
      },
    });
    focusDimShared = { geometry, material };
  }
  return focusDimShared;
};

/** Pre-warms the focus dim's shader program so the first tower selection
 * doesn't pay a one-time shader-compile stall. */
export const FocusDimPrewarm: FC = () => {
  const { geometry, material } = getFocusDimShared();
  return (
    <group visible={false}>
      <mesh
        geometry={geometry}
        material={material}
        frustumCulled={false}
        renderOrder={999}
        raycast={() => null}
      />
    </group>
  );
};

FocusDimPrewarm.displayName = "FocusDimPrewarm";

/** Focus dim for the selected tower: everything outside the tower's range disc
 * is gently darkened. Purely view-side (reads the selection from the world,
 * animates on the render clock); skipped under `prefers-reduced-motion` (the
 * dim snaps on/off instead of fading). */
export const FocusDim: FC = () => {
  const selectedTower = useSelectedTower();
  const towerTypes = useGameStore(towerTypesSelector);
  const tileSize = useGameStore(tileSizeSelector);
  // Level statics live on the world's `IsLevel` entity.
  const { gridSize } = useLevelStatics();
  const towers = useTowerSnapshots();
  const reducedMotion = useReducedMotion();

  const world = useWorld();
  const meshRef = useRef<Mesh>(null);
  const fadeRef = useRef(0);

  // Shared for the whole session; nothing is disposed on unmount.
  const { geometry, material } = getFocusDimShared();

  // Re-set the disc when the selected tower or its effective range changes.
  useEffect(() => {
    if (!selectedTower || !gridSize || !tileSize) return;
    const radius = getPlanetRadius(gridSize, tileSize);
    const { surfacePoint, normal } = flatFieldToSphereSurface(
      selectedTower.x,
      selectedTower.z,
      radius
    );
    const effectiveRange = getEffectiveTowerCombatStats(
      selectedTower,
      towers,
      towerTypes ?? {}
    ).range;
    const uniforms = material.uniforms;
    (uniforms["uCenter"].value as Vector3).copy(surfacePoint);
    (uniforms["uNormal"].value as Vector3).copy(normal);
    uniforms["uRadius"].value = effectiveRange;
    uniforms["uSoftness"].value = Math.max(0.3, effectiveRange * 0.15);
  }, [selectedTower, towers, towerTypes, gridSize, tileSize, material]);

  // The fade reads the selection directly from the world (not a React state
  // snapshot), because the render clock keeps ticking between re-renders.
  useFrame((state, delta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const uniforms = material.uniforms;

    // Fade animates even while paused (view feedback, not simulation).
    const hasSelection =
      world.queryFirst(IsTower, IsSelectedTower) !== undefined;
    const target = hasSelection ? 1 : 0;
    let fade = fadeRef.current;
    if (reducedMotion) {
      fade = target;
    } else {
      const dt = Math.min(delta, 0.05);
      fade += (target - fade) * (1 - Math.exp(-FADE_RATE * dt));
      if (Math.abs(target - fade) < FADE_EPSILON) fade = target;
    }
    fadeRef.current = fade;

    // Keep the camera matrices fresh so the ray test tracks a moving camera.
    const camera = state.camera;
    (uniforms["uInvProjection"].value as Matrix4)
      .copy(camera.projectionMatrix)
      .invert();
    (uniforms["uViewToWorld"].value as Matrix4).copy(camera.matrixWorld);

    uniforms["uFade"].value = fade;
    // Skip the draw once the dim has faded out.
    mesh.visible = fade > 0.001;
  });

  return (
    <mesh
      ref={meshRef}
      geometry={geometry}
      material={material}
      visible={false}
      frustumCulled={false}
      renderOrder={999}
      raycast={() => null}
    />
  );
};

FocusDim.displayName = "FocusDim";
