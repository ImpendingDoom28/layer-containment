import { FC, memo, useLayoutEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  Color,
  DoubleSide,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
} from "three";

import { useLevelStatics } from "../../../core/hooks/useLevelStatics";
import { getCssColorValue } from "../../ui/lib/cssUtils";
import {
  getGroundSegments,
  getPlanetSphereMeshPositionY,
} from "../../../utils/planetSurfaceMapping";
import { freezeSubtree } from "../../../utils/freezeSubtree";

// The shell sits just above the planet's surface (a hair over the veins' own
// lift) so its rim never z-fights the regolith.
const SHELL_LIFT = 0.12;
// The glow's thickness, in planet-radius units of "how grazing the view is":
// the rim band is where the shell's own silhouette sits (1 - facing → 0), and
// the glow falls off toward the disc interior (facing → 1). The band keeps a
// constant relative thickness at every camera distance, so the limb reads as
// a thin atmosphere from the title pose and from the board alike.
const RIM_POWER = 3.2;
// The interior stays transparent so the lit disc (and the board) reads through
// the shell — only the limb glows.
const INNER_FADE = 0.25;

const ATMOSPHERE_VERTEX_SHADER = /* glsl */ `
varying vec3 vNormalWorld;
varying vec3 vViewDir;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vNormalWorld = normalize(mat3(modelMatrix) * normal);
  vViewDir = normalize(cameraPosition - worldPos.xyz);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const ATMOSPHERE_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uColor;
uniform float uRimPower;
uniform float uInnerFade;

varying vec3 vNormalWorld;
varying vec3 vViewDir;

void main() {
  float facing = abs(dot(normalize(vNormalWorld), normalize(vViewDir)));
  // The limb: grazing view angles (facing → 0) glow, the disc interior
  // (facing → 1) stays clear. The smoothstep keeps the transition soft so the
  // halo has a gentle outer falloff instead of a hard edge.
  float rim = pow(1.0 - facing, uRimPower);
  float inner = smoothstep(0.0, uInnerFade, facing);
  float alpha = rim * inner;
  gl_FragColor = vec4(uColor, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/**
 * The planet's atmosphere: a thin additive shell around the sphere whose limb
 * glows where the view grazes the surface (the classic backlit rim) and whose
 * interior stays transparent, so the planet reads as a body wrapped in a faint
 * halo of light instead of a flat disc. The glow rides the scene's cyan sky
 * palette (the same emissive the water and the vein pulses carry), matching
 * the skybox horizon. Purely view-side: no simulation, raycast-disabled, and
 * frozen like the other static planet shells.
 */
export const PlanetAtmosphere: FC = memo(() => {
  const { radius } = useLevelStatics();

  // One shell per planet size, built on the same facet grid as Ground so the
  // shell's chords sag with the surface (the constant lift holds on every
  // facet, exactly like the veins' carrier).
  const geometry = useMemo(() => {
    if (radius <= 0) return null;
    const segments = getGroundSegments(radius);
    return new SphereGeometry(radius + SHELL_LIFT, segments, segments);
  }, [radius]);

  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: {
          uColor: {
            value: new Color(getCssColorValue("scene-water-emissive")),
          },
          uRimPower: { value: RIM_POWER },
          uInnerFade: { value: INNER_FADE },
        },
        vertexShader: ATMOSPHERE_VERTEX_SHADER,
        fragmentShader: ATMOSPHERE_FRAGMENT_SHADER,
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
        side: DoubleSide,
      }),
    []
  );

  const meshRef = useRef<Mesh>(null);
  useLayoutEffect(() => {
    if (meshRef.current) freezeSubtree(meshRef.current);
  }, [geometry]);

  useLayoutEffect(() => {
    return () => {
      geometry?.dispose();
    };
  }, [geometry]);
  useLayoutEffect(() => {
    return () => {
      material.dispose();
    };
  }, [material]);

  if (!geometry) return null;

  return (
    <group name="planet-atmosphere">
      <mesh
        ref={meshRef}
        name="planet-atmosphere-shell"
        geometry={geometry}
        material={material}
        position={[0, getPlanetSphereMeshPositionY(radius), 0]}
        raycast={() => null}
      />
    </group>
  );
});

PlanetAtmosphere.displayName = "PlanetAtmosphere";