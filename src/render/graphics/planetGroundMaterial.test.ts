import { ShaderLib } from "three";
import type { WebGLProgramParametersWithUniforms, WebGLRenderer } from "three";
import { describe, expect, it } from "vitest";

import { createPlanetGroundMaterial } from "./planetGroundMaterial";
import {
  CLOUD_SHADOW_DECL_GLSL,
  CLOUD_SHADOW_PROJECTION_GLSL,
} from "./cloudShadow";
import { CRACK_SOFTNESS, TERRAIN_NOISE_GLSL } from "./terrainNoise";

// three r183 no longer exports the old `Shader` type; onBeforeCompile now
// receives WebGLProgramParametersWithUniforms. The tests only need the three
// mutable fields the hook patches.
type ShaderStub = Pick<
  WebGLProgramParametersWithUniforms,
  "uniforms" | "vertexShader" | "fragmentShader"
>;

const minimalShaderForHook: ShaderStub = {
  uniforms: {},
  vertexShader: ShaderLib.standard.vertexShader,
  fragmentShader: ShaderLib.standard.fragmentShader,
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

    const fragment = shader.fragmentShader;
    expect(fragment).toContain("terrainFootprint( groundXZ )");
    expect(fragment).toContain("terrainFbm( groundXZ * 0.05");
    expect(fragment).toContain("terrainFbm( groundXZ * 0.03");
    expect(fragment).toContain("uRegolithShadow, 0.55 * basin");
    expect(fragment).toContain("uRegolithHighlight, 0.095 * ledge");
    expect(fragment).toContain(
      "ledge *= 1.0 - smoothstep( 0.045, 0.22, footprint )"
    );
    expect(fragment.match(/terrainFbmGradient\( .*groundXZ/g)).toHaveLength(3);
    expect(fragment).toContain("transpose( bedding ) * bed.yz");
    expect(fragment).toContain("transpose( fracture ) * fault.yz");
    expect(fragment).toContain("normalMatrix * vec3( slope.x, 0.0, slope.y )");
    expect(fragment).toContain("tilt - n * dot( tilt, n )");
    expect(fragment).toContain(
      "terrainNormal( normal, uReliefStrength * slope )"
    );
    expect(shader.uniforms["uReliefStrength"].value).toBe(0.9);
    expect(fragment).toContain("reflectedLight.directSpecular *= sheenWeight;");
    expect(fragment).toContain(
      "reflectedLight.indirectSpecular *= sheenWeight;"
    );
    expect(fragment).toContain(
      "reflectedLight.indirectSpecular *= 1.0 - 0.2 * cloudShade;"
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
    expect(shader.fragmentShader).toContain(CLOUD_SHADOW_PROJECTION_GLSL);
    expect(shader.fragmentShader).toContain(
      "if ( uCloudShadowStrength > 0.0 )"
    );
    expect(shader.uniforms["uCloudDriftRotation"]).toBeDefined();
    expect(shader.uniforms["uCloudShadowStrength"]).toBeDefined();
  });

  it("carves recessed crack lines (dark mix, roughness lift)", () => {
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
    expect(shader.uniforms["uCrackWidth"].value).toBe(CRACK_SOFTNESS);
    expect(shader.uniforms["uCrackDarkness"]).toBeDefined();
    const fragment = shader.fragmentShader;
    expect(fragment.match(/planetCrackField\( groundXZ/g)).toHaveLength(1);
    expect(fragment).toContain(
      "planetCrackField( groundXZ, footprint, uCrackWidth )"
    );
    expect(fragment).toContain(
      "mix( reg, uCrackColor, uCrackDarkness * crackMask )"
    );
    expect(fragment).toContain(
      "roughnessFactor + 0.10 - 0.08 * stone - 0.13 * mineral + 0.12 * crackMask"
    );
    expect(fragment).not.toContain("crackViewGrad");
  });
});
