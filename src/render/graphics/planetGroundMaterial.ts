import { MeshStandardMaterial } from "three";

import { bindRegolith, type RegolithParams } from "./regolithShader";

export type PlanetGroundMaterialParams = RegolithParams;

export const createPlanetGroundMaterial = (
  params: PlanetGroundMaterialParams
): MeshStandardMaterial => {
  const mat = new MeshStandardMaterial({
    color: params.baseColor,
    metalness: params.metalness,
    roughness: params.roughness,
  });

  mat.onBeforeCompile = (shader) => {
    // The sphere's own XZ rotates with the board during the menu spin.
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec3 vPlanetWorldPos;`
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
vPlanetWorldPos = transformed;`
      );
    bindRegolith(shader, params);
  };
  mat.customProgramCacheKey = () => "planet_ground";
  return mat;
};
