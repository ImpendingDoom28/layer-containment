import type { WebGLProgramParametersWithUniforms, WebGLRenderer } from "three";
import { describe, expect, it } from "vitest";

import { createPlanetGroundMaterial } from "./planetGroundMaterial";
import {
  CLOUD_SHADOW_DECL_GLSL,
  cloudShadowProjection,
} from "./cloudShadow";
import { TERRAIN_NOISE_GLSL } from "./terrainNoise";

// three r183 no longer exports the old `Shader` type; onBeforeCompile now
// receives WebGLProgramParametersWithUniforms. The tests only need the three
// mutable fields the hook patches.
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
    // Tints ride uniforms, not program variants: one program serves the
    // whole sphere regardless of the material's color.
    const otherMat = createPlanetGroundMaterial({
      ...sampleParams,
      baseColor: "#000000",
    });
    expect(otherMat.customProgramCacheKey?.()).toBe(
      mat.customProgramCacheKey?.()
    );
  });

  it("injects the shared regolith field sampled in the sphere's object XZ", () => {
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

    // The same shared planet field as the tile material (inlined verbatim),
    // sampled in the sphere's own (object) XZ so the surface texture turns
    // WITH the sphere when it rotates (the main menu spins the planet beneath
    // a stationary camera) instead of staying pinned to the world.
    expect(shader.fragmentShader).toContain(TERRAIN_NOISE_GLSL);
    expect(shader.vertexShader).toContain("vPlanetWorldPos = transformed;");
    expect(shader.fragmentShader).toContain("varying vec3 vPlanetWorldPos;");
    expect(shader.fragmentShader).toContain("vPlanetWorldPos.xz");

    expect(shader.uniforms["uRegolithHighlight"]).toBeDefined();
    expect(shader.uniforms["uRegolithShadow"]).toBeDefined();

    // Color terms: mottling, grain, tonal patches, specks, grit and seams —
    // the same regolith treatment as the tile tops, so the exposed ring and
    // the board are one color (no extra darkening).
    expect(shader.fragmentShader).toContain("terrainFbm( gp * 0.9 )");
    expect(shader.fragmentShader).toContain("terrainFbm( gp * 5.0 )");
    expect(shader.fragmentShader).toContain("uRegolithHighlight, speckle * 0.16");
    expect(shader.fragmentShader).toContain("uRegolithShadow, grit * 0.22");
    expect(shader.fragmentShader).toContain("diffuseColor.rgb = reg;");

    // Roughness: a matte ground whose grain breathes the specular slightly.
    expect(shader.fragmentShader).toContain(
      "roughnessFactor *= 0.92 + 0.08 * ( 0.5 + rGrain * 0.5 );"
    );

    // Bump: two height fields tilt the normal — the coarse relief (the
    // low-frequency tone field as a height map) and the fine grain (the FBM's
    // closed-form gradient), the tilt strength riding a uniform shared with
    // the tile tops.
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

  it("projects the analytical cloud shadow along the key-light direction", () => {
    const mat = createPlanetGroundMaterial({
      ...sampleParams,
      planetRadius: 20,
    });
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

    // The projection's declarations ride the shared module (inlined verbatim),
    // and the body walks the sphere's object-space position (the planet frame)
    // along the key-light direction to the cloud shell — no shadow map, no
    // depth pass. The whole walk is gated by the shared strength uniform.
    expect(shader.fragmentShader).toContain(CLOUD_SHADOW_DECL_GLSL);
    expect(shader.fragmentShader).toContain(
      cloudShadowProjection("vPlanetWorldPos", "vec3( 0.0 )")
    );
    expect(shader.fragmentShader).toContain(
      "if ( uCloudShadowStrength > 0.0 )"
    );
    expect(shader.uniforms["uCloudDrift"]).toBeDefined();
    expect(shader.uniforms["uCloudShadowStrength"]).toBeDefined();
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

    // The crack tint/width/darkness ride uniforms (one program for the scene).
    expect(shader.uniforms["uCrackColor"]).toBeDefined();
    expect(shader.uniforms["uCrackWidth"]).toBeDefined();
    expect(shader.uniforms["uCrackDarkness"]).toBeDefined();

    // Color: the crack field carves a recessed dark line into the regolith.
    // The field is computed once at main() scope and reused by the roughness
    // chunk, so the expensive crack evaluation is not paid per chunk (a
    // finite-difference normal tilt was too costly to keep under software GL).
    expect(shader.fragmentShader).toContain(
      "float crackField = planetCrackField( vPlanetWorldPos.xz * 1.1 );"
    );
    expect(shader.fragmentShader).toContain("uCrackDarkness");
    // Roughness: the recesses read rougher still.
    expect(shader.fragmentShader).toContain(
      "roughnessFactor = min( 1.0, roughnessFactor + smoothstep( 0.0, uCrackWidth, crackField ) * 0.06 );"
    );
    // The crack treatment is colour + roughness only: no normal tilt (that was
    // the costly part), so the grain bump is the only normal perturbation.
    expect(shader.fragmentShader).not.toContain("crackViewGrad");
  });
});
