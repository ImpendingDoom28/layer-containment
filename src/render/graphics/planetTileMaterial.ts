import { MeshStandardMaterial, Vector2 } from "three";

import { getCssColorValue } from "../../ui/kit/lib/cssUtils";
import { bindRegolith, type RegolithParams } from "./regolithShader";

export type PlanetTileMaterialParams = RegolithParams & {
  emissive: string;
  emissiveIntensity: number;
  tileHalfHeight: number;
  transparent?: boolean;
  opacity?: number;
  /** Flat XZ of the slab centre in the spinning board's frame. */
  boardSampleOffset?: Vector2;
};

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
      value: params.boardSampleOffset ?? new Vector2(0, 0),
    };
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
varying float vPlanetTop;
varying float vPlanetLocalY;`
    );
    bindRegolith(
      shader,
      params,
      `float sideGrad = 1.0 - smoothstep( -uTileHalfHeight, uTileHalfHeight, vPlanetLocalY );
diffuseColor.rgb *= mix( 1.0, 0.91 + 0.09 * grain.x - 0.18 * sideGrad, 1.0 - vPlanetTop );`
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
