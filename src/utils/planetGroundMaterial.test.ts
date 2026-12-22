import type { WebGLProgramParametersWithUniforms, WebGLRenderer } from "three";
import { describe, expect, it } from "vitest";

import { createPlanetGroundMaterial } from "./planetGroundMaterial";
import { TERRAIN_NOISE_GLSL } from "./terrainNoise";

// The tests only need the three mutable fields the hook patches.
type ShaderStub = Pick<
  WebGLProgramParametersWithUniforms,
  "uniforms" | "vertexShader" | "fragmentShader"
>;

const minimalShaderForHook: ShaderStub = {
  uniforms: {},
  vertexShader: `#include <common>
 #include <project_vertex>`,
  fragmentShader: `#include <common>
 #include <color_fragment>
 #include <roughnessmap_fragment>
 #include <normal_fragment_maps>`,
};

const sampleParams = {
  baseColor: "#374151",
  metalness: 0.05,
  roughness: 0.88,
  regolithHighlight: "#6b7280",
  regolithShadow: "#1f2937",
};

describe("createPlanetGroundMaterial", () => {
  it("exposes onBeforeCompile and a single program cache key for the scene", () => {
    const mat = createPlanetGroundMaterial(sampleParams);

    expect(mat.onBeforeCompile).toBeDefined();
    expect(mat.customProgramCacheKey).toBeDefined();
    expect(mat.customProgramCacheKey?.()).toBe("planet_ground");
    // One program serves the whole sphere regardless of color.
    const otherMat = createPlanetGroundMaterial({
      ...sampleParams,
      baseColor: "#000000",
    });
    expect(otherMat.customProgramCacheKey?.()).toBe(
      mat.customProgramCacheKey?.()
    );
  });

  it("injects the shared regolith field sampled in world XZ", () => {
    const mat = createPlanetGroundMaterial(sampleParams);
    const shader: ShaderStub = {
      uniforms: { ...minimalShaderForHook.uniforms },
      vertexShader: minimalShaderForHook.vertexShader,
      fragmentShader: minimalShaderForHook.fragmentShader,
    };

    const onBeforeCompile = mat.onBeforeCompile;
    if (onBeforeCompile == null) {
      throw new Error("expected onBeforeCompile");
    }
    onBeforeCompile(
      shader as WebGLProgramParametersWithUniforms,
      {} as WebGLRenderer
    );

    // The same shared planet field as the tile material.
    expect(shader.fragmentShader).toContain(TERRAIN_NOISE_GLSL);
    expect(shader.vertexShader).toContain("vPlanetWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;");
    expect(shader.fragmentShader).toContain("varying vec3 vPlanetWorldPos;");
    expect(shader.fragmentShader).toContain("vPlanetWorldPos.xz");

    expect(shader.uniforms["uRegolithHighlight"]).toBeDefined();
    expect(shader.uniforms["uRegolithShadow"]).toBeDefined();

    // Same regolith treatment as the tile tops.
    expect(shader.fragmentShader).toContain("terrainFbm( gp * 0.9 )");
    expect(shader.fragmentShader).toContain("terrainFbm( gp * 5.0 )");
    expect(shader.fragmentShader).toContain("uRegolithHighlight, speckle * 0.16");
    expect(shader.fragmentShader).toContain("uRegolithShadow, grit * 0.22");
    expect(shader.fragmentShader).toContain("diffuseColor.rgb = reg;");

    expect(shader.fragmentShader).toContain(
      "roughnessFactor *= 0.92 + 0.08 * ( 0.5 + rGrain * 0.5 );"
    );

    // Two height fields tilt the normal.
    expect(shader.uniforms["uReliefStrength"]).toBeDefined();
    expect(shader.fragmentShader).toContain(
      "reliefWorldGrad = terrainFbmGradient( bp * 0.35 + vec2( 4.7, 9.1 ) ) * 0.35"
    );
    expect(shader.fragmentShader).toContain(
      "reliefViewGrad = ( viewMatrix * vec4( reliefWorldGrad, 0.0 ) ).xyz"
    );
    expect(shader.fragmentShader).toContain(
      "grainViewGrad = ( viewMatrix * vec4( grainWorldGrad, 0.0 ) ).xyz"
    );
    expect(shader.fragmentShader).toContain(
      "normal = normalize( normal - uReliefStrength * reliefViewGrad - 0.06 * grainViewGrad );"
    );
  });

  it("carves recessed crack lines (dark mix, roughness lift, normal tilt)", () => {
    const mat = createPlanetGroundMaterial(sampleParams);
    const shader: ShaderStub = {
      uniforms: { ...minimalShaderForHook.uniforms },
      vertexShader: minimalShaderForHook.vertexShader,
      fragmentShader: minimalShaderForHook.fragmentShader,
    };

    const onBeforeCompile = mat.onBeforeCompile;
    if (onBeforeCompile == null) {
      throw new Error("expected onBeforeCompile");
    }
    onBeforeCompile(
      shader as WebGLProgramParametersWithUniforms,
      {} as WebGLRenderer
    );

    expect(shader.uniforms["uCrackColor"]).toBeDefined();
    expect(shader.uniforms["uCrackWidth"]).toBeDefined();
    expect(shader.uniforms["uCrackDarkness"]).toBeDefined();

    // The crack field is computed once at main() scope and reused.
    expect(shader.fragmentShader).toContain(
      "float crackField = planetCrackField( vPlanetWorldPos.xz * 1.6 );"
    );
    expect(shader.fragmentShader).toContain("uCrackDarkness");
    expect(shader.fragmentShader).toContain(
      "roughnessFactor = min( 1.0, roughnessFactor + smoothstep( 0.0, uCrackWidth, crackField ) * 0.06 );"
    );
    // No normal tilt (the costly part).
    expect(shader.fragmentShader).not.toContain("crackViewGrad");
  });
});
