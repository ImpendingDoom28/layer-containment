import { type BoxGeometry, Color, MeshStandardMaterial } from "three";

import {
  CLOUD_SHADOW_PROJECTION_GLSL,
  bindCloudShadow,
  configureCloudShadowUniforms,
} from "./cloudShadow";
import { TERRAIN_NOISE_GLSL, TERRAIN_NORMAL_GLSL } from "./terrainNoise";

type CreatePathMaterialParams = {
  color: string;
  /** Lighter tone for the compacted tracks. */
  highlight: string;
  /** Darker tone for the shoulders. */
  shadow: string;
  /** The planet radius (world units) for the analytical cloud-shadow
      projection's per-board scalars. The projection itself is gated by the
      shared strength uniform, which `PlanetClouds` writes on mount/unmount —
      scenes without the shell keep it at 0 and the surface is untouched. */
  planetRadius?: number;
};

// Reuse the existing UVs before the path is merged. Local X runs along a
// strip, Z across it. Adjacent chunks share the same end weights. Square
// waypoint caps get zero on both ends, including shared junctions.
export const setPathWearUV = (
  box: BoxGeometry,
  startWear: number,
  endWear: number
): void => {
  const positions = box.getAttribute("position");
  const uv = box.getAttribute("uv");
  for (let i = 0; i < positions.count; i++) {
    uv.setXY(
      i,
      positions.getX(i) < 0 ? startWear : endWear,
      Math.sign(positions.getZ(i))
    );
  }
};

export const createPathMaterial = (
  params: CreatePathMaterialParams
): MeshStandardMaterial => {
  const mat = new MeshStandardMaterial({
    color: params.color,
    metalness: 0,
    roughness: 0.96,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms["uPathHighlight"] = {
      value: new Color(params.highlight),
    };
    shader.uniforms["uPathShadow"] = { value: new Color(params.shadow) };
    // The analytical cloud shadow reads the module-singleton uniform objects
    // (the shell's frame loop writes the drift and the on/off gate; see
    // `cloudShadow.ts`), so the per-board scalars are written here too — the
    // material is created once per scene and the cache key stays constant.
    if (params.planetRadius != null && params.planetRadius > 0) {
      configureCloudShadowUniforms(params.planetRadius);
    }
    bindCloudShadow(shader);

    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <common>",
      `#include <common>
varying vec3 vPathWorldPos;
varying vec2 vWear;
uniform vec3 uPathHighlight;
uniform vec3 uPathShadow;
${TERRAIN_NOISE_GLSL}
${TERRAIN_NORMAL_GLSL}`
    );

    // `transformed` is the mesh's OWN (object) position. The pattern is sampled
    // in object space, not world space: the surface texture then turns WITH the
    // mesh when the planet spins (the main menu turns the whole board), instead
    // of sliding across it. The strip geometry is baked in world space and the
    // mesh carries no transform of its own, so its object space is the board's
    // natural frame — every strip chunk still shares one continuous field.
    shader.vertexShader = shader.vertexShader.replace(
      "#include <common>",
      `#include <common>
varying vec3 vPathWorldPos;
varying vec2 vWear;`
    );
    shader.vertexShader = shader.vertexShader.replace(
      "#include <project_vertex>",
      `#include <project_vertex>
vPathWorldPos = transformed;
vWear = uv;`
    );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
vec2 pathXZ = vPathWorldPos.xz;
float footprint = terrainFootprint( pathXZ );
vec3 wear = terrainFbmGradient( pathXZ * 1.6 + vec2( 3.1, 7.7 ), footprint * 1.6 );
vec3 grain = terrainFbmGradient( pathXZ * 8.0, footprint * 8.0 );
float grit = terrainSample( pathXZ * 26.0 ).x * ( 1.0 - smoothstep( 0.006, 0.019, footprint ) );
// Fade the cross-section out over the cap overlap. Keep the mottling
// continuous through turns and multi-lane junctions.
float straight = smoothstep( 0.5, 1.0, vWear.x );
float across = abs( vWear.y ) + 0.22 * wear.x + 0.17 * grain.x + 0.07 * grit;
float shoulder = smoothstep( 0.62, 1.02, across ) * straight;
float track = ( 1.0 - smoothstep( 0.04, 0.20, abs( across - 0.42 ) ) ) * straight;
diffuseColor.rgb *= 1.14 + 0.49 * wear.x + 0.65 * grain.x + 0.42 * grit;
diffuseColor.rgb = mix( diffuseColor.rgb, uPathHighlight, 0.052 + 0.090 * track );
diffuseColor.rgb = mix( diffuseColor.rgb, uPathShadow, 0.65 * shoulder );
${CLOUD_SHADOW_PROJECTION_GLSL}`
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
roughnessFactor = min( 1.0, roughnessFactor - 0.06 * track + 0.04 * shoulder );`
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
normal = terrainNormal( normal, 0.04 * wear.yz + ( 0.087 + 0.055 * shoulder ) * grain.yz );`
      )
      .replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
reflectedLight.directSpecular *= 0.36;
reflectedLight.indirectSpecular *= 0.36;`
      );
  };

  // Tints ride uniforms, not program variants: one compile for every path in
  // the scene.
  mat.customProgramCacheKey = () => "path_stone";

  return mat;
};
