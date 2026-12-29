import { Color, MeshStandardMaterial, Vector2 } from "three";

import { getCssColorValue } from "../components/ui/lib/cssUtils";
import {
  CLOUD_SHADOW_DECL_GLSL,
  cloudShadowProjection,
  cloudShadowUniforms,
  configureCloudShadowUniforms,
} from "./cloudShadow";
import { TERRAIN_NOISE_GLSL } from "./terrainNoise";

export type PlanetTileMaterialParams = {
  baseColor: string;
  emissive: string;
  emissiveIntensity: number;
  metalness: number;
  roughness: number;
  tileHalfHeight: number;
  regolithHighlight: string;
  regolithShadow: string;
  crackColor?: string;
  crackWidth?: number;
  crackDarkness?: number;
  /** Normal-tilt strength for the coarse relief (world-space low-frequency
      height field); shared with the exposed ring so the board and the planet
      read as one surface. Small values keep the tiles weathered stone, not
      mountains. */
  reliefStrength?: number;
  transparent?: boolean;
  opacity?: number;
  /** The tile's flat board position (its XZ in the board frame). The regolith
      field is sampled at this coordinate instead of the tile's own local mesh
      space, so every tile of a slab height samples one continuous field across
      the whole board — the same field the exposed ring and the path sample —
      and the pattern turns WITH the planet when the menu spins it (the board
      frame rides the spin group) instead of each tile repeating its own tiny
      local patch. */
  boardSampleOffset?: Vector2;
  /** The planet radius (world units) for the analytical cloud-shadow
    projection's per-board scalars. The projection itself is gated by the
    shared strength uniform, which `PlanetClouds` writes on mount/unmount —
    scenes without the shell keep it at 0 and the surface is untouched. */
  planetRadius?: number;
};

/**
 * The land-tile slab's regolith surface: a procedural stone painted in the
 * tile's board-frame XZ (its local space shifted by `boardSampleOffset`) with
 * the shared planet terrain field (see `terrainNoise`), so the tile tops are one
 * continuous surface that the exposed ground sphere around the board picks up
 * seamlessly — no per-tile patchwork, no UV seams, no texture asset. The pattern
 * turns WITH the tile when the planet spins (the main menu turns the whole
 * board), instead of sliding across it.
 *
 * The top face carries the full treatment: low-frequency mottling and tonal
 * patches (large-scale), FBM grain (fine), sparse mineral specks, dark grit,
 * faint seams between the slabs, and the same two large-scale features the
 * exposed ring carries (a broad tonal sweep and a few dark basins), so the
 * board and the planet read as one surface at disc scale. The side faces —
 * visible only at the board's rim, at canyon edges, and in the editor's thin
 * slabs — darken
 * toward the base along the slab's local Y (a vertex-attribute gradient, so
 * no extra geometry) with the same grain, reading as a solid stone block
 * rather than a sticker. The grain also modulates the roughness and the
 * fragment normal (tilted against the FBM's analytic gradient, the same
 * closed-form derivative the path material uses), kept small so the surface
 * reads as weathered regolith, not relief. On top of that fine grain the
 * normal also tilts against a coarse relief height field (the low-frequency
 * tone field as a height map), so the board carries gentle dunes and hollows
 * that catch the light — terrain depth without moving the flat,
 * analytically-picked gameplay surface.
 *
 * All tints ride uniforms and the slab half-height is a uniform, so every
 * tile in the scene shares one GLSL program (`customProgramCacheKey`); the
 * slabs share one material per slab height AND per board position (the
 * regolith field is sampled at the tile's board-frame coordinate, so each
 * tile carries its own offset — one material per tile, but the field is one
 * continuous surface across the whole board).
 *
 * The shared field also carries the planet's crack lines (`planetCrackField`
 * in `terrainNoise`): thin recessed lines (a dark color mix and a roughness
 * lift) carved into the slab tops with the same object-space sample as the
 * exposed ring, so a crack runs continuously from a tile top across the board
 * rim into the planet. The field is evaluated once per fragment and kept to a
 * single FBM octave stack (no domain warp, no normal tilt) so the fragment
 * shader stays cheap under software GL.
 */
export const createPlanetTileMaterial = (
  params: PlanetTileMaterialParams
): MeshStandardMaterial => {
  const mat = new MeshStandardMaterial({
    color: params.baseColor,
    emissive: params.emissive,
    emissiveIntensity: params.emissiveIntensity,
    metalness: params.metalness,
    roughness: params.roughness,
    transparent: params.transparent ?? false,
    opacity: params.opacity ?? 1,
  });

  const halfH = params.tileHalfHeight;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms["uTileHalfHeight"] = { value: halfH };
    shader.uniforms["uBoardSampleOffset"] = {
      value:
        params.boardSampleOffset ?? new Vector2(0, 0),
    };
    shader.uniforms["uRegolithHighlight"] = {
      value: new Color(params.regolithHighlight),
    };
    shader.uniforms["uRegolithShadow"] = {
      value: new Color(params.regolithShadow),
    };
    shader.uniforms["uCrackColor"] = {
      value: new Color(params.crackColor ?? "#0b0f14"),
    };
    shader.uniforms["uCrackWidth"] = {
      value: params.crackWidth ?? 0.055,
    };
    shader.uniforms["uCrackDarkness"] = {
      value: params.crackDarkness ?? 0.82,
    };
    shader.uniforms["uReliefStrength"] = {
      value: params.reliefStrength ?? 0.9,
    };
    // The analytical cloud shadow reads the module-singleton uniform objects
    // (the shell's frame loop writes the drift and the on/off gate; see
    // `cloudShadow.ts`), so the per-board scalars are written here too — the
    // material is created once per scene and the cache key stays constant.
    if (params.planetRadius != null && params.planetRadius > 0) {
      configureCloudShadowUniforms(params.planetRadius);
    }
    shader.uniforms["uCloudCoverage"] = cloudShadowUniforms.uCloudCoverage;
    shader.uniforms["uCloudNoiseScale"] = cloudShadowUniforms.uCloudNoiseScale;
    shader.uniforms["uCloudDrift"] = cloudShadowUniforms.uCloudDrift;
    shader.uniforms["uCloudShellRadius"] =
      cloudShadowUniforms.uCloudShellRadius;
    shader.uniforms["uPlanetRadius"] = cloudShadowUniforms.uPlanetRadius;
    shader.uniforms["uCloudShadowStrength"] =
      cloudShadowUniforms.uCloudShadowStrength;

    shader.vertexShader = shader.vertexShader.replace(
      "#include <common>",
      `#include <common>
uniform float uTileHalfHeight;
uniform vec2 uBoardSampleOffset;
varying float vPlanetTop;
varying vec3 vPlanetWorldPos;
varying float vPlanetLocalY;`
    );

    shader.vertexShader = shader.vertexShader.replace(
      "#include <project_vertex>",
      `#include <project_vertex>
vPlanetWorldPos = vec3( transformed.x + uBoardSampleOffset.x, transformed.y, transformed.z + uBoardSampleOffset.y );
vPlanetTop = float( transformed.y >= uTileHalfHeight - 0.0001 );
vPlanetLocalY = transformed.y;`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <common>",
      `#include <common>
uniform float uTileHalfHeight;
uniform vec3 uRegolithHighlight;
uniform vec3 uRegolithShadow;
uniform vec3 uCrackColor;
uniform float uCrackWidth;
uniform float uCrackDarkness;
uniform float uReliefStrength;
varying float vPlanetTop;
varying vec3 vPlanetWorldPos;
varying float vPlanetLocalY;
${TERRAIN_NOISE_GLSL}
${CLOUD_SHADOW_DECL_GLSL}`
    );

    // Color: the shared regolith field, sampled in the tile's own XZ so
    // adjacent tiles and the ground sphere form one continuous surface AND the
    // pattern turns with the tile when the planet spins. The top face gets the
    // full treatment; the side faces (the slab's edges, visible at the board
    // rim / canyon edges / editor) darken toward the base along the slab's
    // local Y. The crack lines carve recessed cuts into the top face (the same
    // object-space field the ring samples, so a crack runs continuously across
    // the board rim).
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <color_fragment>",
      `#include <color_fragment>
// The crack field is expensive under software GL (each planetCrackField
// evaluates three FBM octaves), so it is computed once here at main() scope
// and reused by the roughness chunk below — re-evaluating it per chunk
// multiplied the fragment cost and stalled the WebGL scene on the GPU-less CI
// runners (the Playwright suite ran past its job budget). The recesses read
// through the colour and roughness alone; a finite-difference normal tilt was
// too costly to keep.
float crackField = planetCrackField( vPlanetWorldPos.xz * 1.6 );
{
	vec2 tp = vPlanetWorldPos.xz;
	float mottle = terrainFbm( tp * 0.9 );
	float grain = terrainFbm( tp * 5.0 );
	float tone = terrainFbm( tp * 0.35 + vec2( 4.7, 9.1 ) );
	float speckle = smoothstep( 0.32, 0.46, terrainValueNoise( tp * 14.0 ) );
	float grit = smoothstep( 0.36, 0.5, terrainValueNoise( tp * 26.0 + vec2( 3.7, 9.2 ) ) );
	float seam = smoothstep( 0.47, 0.5, abs( terrainValueNoise( tp * 4.5 + vec2( 7.3, 1.9 ) ) ) );
	// The same two large-scale features the exposed ring carries (the broad
	// tonal sweep and the dark basins), so the board and the planet read as one
	// surface at disc scale: the ring's spin-visible tonal variation and basins
	// continue across the board rim instead of the board reading as a flat,
	// uniform patch. Sampled in the tile's board-frame XZ, so the fields turn
	// WITH the board when the planet spins.
	float broadTone = terrainFbm( tp * 0.05 + vec2( 2.3, 5.1 ) );
	float basin = smoothstep( 0.15, 0.45, terrainFbm( tp * 0.03 + vec2( 8.9, 1.7 ) ) );
	vec3 reg = diffuseColor.rgb;
	reg *= 0.92 + 0.16 * ( 0.5 + mottle * 0.6 + grain * 0.4 );
	reg *= 1.0 + tone * 0.12;
	reg *= 1.0 + broadTone * 0.8;
	reg = mix( reg, uRegolithShadow, basin * 0.7 );
	reg = mix( reg, uRegolithHighlight, speckle * 0.16 );
	reg = mix( reg, uRegolithShadow, grit * 0.22 );
	reg *= 1.0 - seam * 0.18;
	// The cracks gather into soft patches (the low-frequency tone field,
	// already computed above, stands in for a second crack sample): a zero
	// mask keeps the regolith, a full mask darkens toward the crack tint.
	float crackMask = smoothstep( 0.0, uCrackWidth, crackField ) * smoothstep( -0.1, 0.35, tone );
	reg = mix( reg, reg * ( 1.0 - uCrackDarkness ) + uCrackColor * 0.08, crackMask );
	float side = 1.0 - vPlanetTop;
	float sideGrad = 1.0 - smoothstep( -uTileHalfHeight, uTileHalfHeight, vPlanetLocalY );
	float sideGrain = 0.82 + 0.18 * ( 0.5 + grain * 0.5 );
	float sideDark = 0.82 + 0.18 * ( 1.0 - sideGrad );
 	diffuseColor.rgb = reg * mix( 1.0, sideGrain * sideDark, side );
 }
  ${cloudShadowProjection(
    "vPlanetWorldPos",
    // The varying is the tile's board-frame position (the slab's local XZ
    // shifted by the board offset), so the planet center in this frame is
    // `(0, -(R + epsilon), 0)` down (see planetSurfaceMapping's
    // GROUND_POLE_EPSILON) — the same center the path material uses.
    "vec3( 0.0, -uPlanetRadius - 0.2, 0.0 )"
  )}`
     );

    // Roughness: matte regolith whose grain breathes the specular slightly;
    // the cracks read rougher still (the recesses scatter light, not
    // reflect it).
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <roughnessmap_fragment>",
      `#include <roughnessmap_fragment>
{
	float rGrain = terrainFbm( vPlanetWorldPos.xz * 5.0 );
	roughnessFactor *= 0.92 + 0.08 * ( 0.5 + rGrain * 0.5 );
	roughnessFactor = min( 1.0, roughnessFactor + smoothstep( 0.0, uCrackWidth, crackField ) * 0.06 );
}`
    );

    // Bump: tilt the fragment normal against two height fields — the coarse
    // relief (the low-frequency tone field, the same sample the color uses,
    // as a height map: gentle dunes and hollows the directional light rakes
    // across) and the fine grain (the FBM's analytic gradient, closed form,
    // the same technique as the path material). Both tilts ride the uniform
    // strength so the tile tops and the exposed ring share one height model;
    // the minus is what makes light travel across the surface.
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <normal_fragment_maps>",
      `#include <normal_fragment_maps>
{
	vec2 bp = vPlanetWorldPos.xz;
	vec3 reliefWorldGrad = terrainFbmGradient( bp * 0.35 + vec2( 4.7, 9.1 ) ) * 0.35;
	vec3 reliefViewGrad = ( viewMatrix * vec4( reliefWorldGrad, 0.0 ) ).xyz;
	vec3 grainWorldGrad = terrainFbmGradient( bp * 5.0 ) * 5.0;
	vec3 grainViewGrad = ( viewMatrix * vec4( grainWorldGrad, 0.0 ) ).xyz;
	normal = normalize( normal - uReliefStrength * reliefViewGrad - 0.06 * grainViewGrad );
}`
    );
  };

  // The tint extremes and half-height are uniforms, not program source: all
  // tiles share one program.
  mat.customProgramCacheKey = () => "planet_tile";

  return mat;
};

/**
 * The standard land regolith material for a tile at a board-frame XZ position:
 * the same stone treatment and PBR values the exposed ring samples
 * (`scene-gray-700` base, matte roughness), so the board and the planet read
 * as one surface. `boardSampleOffset` is the tile's flat board position (its
 * XZ in the board frame); the caller caches one material per board position
 * (the regolith field is one continuous surface, so each tile carries its own
 * offset), and `customProgramCacheKey` keeps every material on one GLSL
 * program.
 */
export const createLandRegolithMaterial = (
  pathYOffset: number,
  boardSampleOffset: Vector2,
  overrides: Partial<PlanetTileMaterialParams> = {}
): MeshStandardMaterial =>
  createPlanetTileMaterial({
    baseColor: getCssColorValue("scene-gray-700"),
    emissive: getCssColorValue("scene-black"),
    emissiveIntensity: 0,
    metalness: 0.05,
    roughness: 0.88,
    tileHalfHeight: pathYOffset / 2,
    regolithHighlight: getCssColorValue("scene-regolith-highlight"),
    regolithShadow: getCssColorValue("scene-regolith-shadow"),
    boardSampleOffset,
    ...overrides,
  });
