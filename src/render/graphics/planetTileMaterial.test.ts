import type { WebGLProgramParametersWithUniforms, WebGLRenderer } from "three";
import { ShaderLib, Vector2 } from "three";
import { describe, expect, it } from "vitest";

import { createPlanetGroundMaterial } from "./planetGroundMaterial";
import { createPlanetTileMaterial } from "./planetTileMaterial";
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
  baseColor: "#888888",
  emissive: "#000000",
  emissiveIntensity: 0,
  metalness: 0.2,
  roughness: 0.9,
  tileHalfHeight: 0.25,
  regolithHighlight: "#ffffff",
  regolithShadow: "#333333",
  transparent: false as const,
  opacity: 1,
};

describe("createPlanetTileMaterial", () => {
  it("exposes onBeforeCompile and a program cache key shared by every tile", () => {
    const mat = createPlanetTileMaterial(sampleParams);

    expect(mat.onBeforeCompile).toBeDefined();
    expect(mat.customProgramCacheKey).toBeDefined();
    const key = mat.customProgramCacheKey?.();
    expect(key).toBe("planet_tile");
    // The tint extremes and half-height are uniforms, not program source: all
    // tiles share one program.
    const otherMat = createPlanetTileMaterial({
      ...sampleParams,
      tileHalfHeight: 0.75,
    });
    expect(otherMat.customProgramCacheKey?.()).toBe(key);
  });

  it("injects the object-space regolith field with the expected uniforms", () => {
    const mat = createPlanetTileMaterial(sampleParams);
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

    // The shared planet field is inlined verbatim, and sampled in the tile's
    // board-frame XZ (the vertex shader carries the object position shifted by
    // the board-frame offset), so adjacent tiles and the ground sphere form one
    // continuous surface AND the surface turns with the planet when it spins.
    expect(shader.fragmentShader).toContain(TERRAIN_NOISE_GLSL);
    expect(shader.vertexShader).toContain(
      "vPlanetWorldPos = vec3( transformed.x + uBoardSampleOffset.x, transformed.y, transformed.z + uBoardSampleOffset.y );"
    );
    expect(shader.fragmentShader).toContain("varying vec3 vPlanetWorldPos;");
    expect(shader.fragmentShader).toContain("vPlanetWorldPos.xz");

    expect(shader.uniforms["uTileHalfHeight"]).toBeDefined();
    expect(shader.uniforms["uBoardSampleOffset"]).toBeDefined();
    expect(shader.uniforms["uRegolithHighlight"]).toBeDefined();
    expect(shader.uniforms["uRegolithShadow"]).toBeDefined();

    // Top-face mask plus the side-face local-Y gradient (the slab's edges
    // darken toward the base).
    expect(shader.fragmentShader).toContain("vPlanetTop");
    expect(shader.fragmentShader).toContain("vPlanetLocalY");

    // Compare the actual material hooks. The slab adds only side shading
    // between the shared top color and the lighting chunks.
    const ground = { ...minimalShaderForHook, uniforms: {} };
    const sphere = createPlanetGroundMaterial(sampleParams);
    sphere.onBeforeCompile(
      ground as WebGLProgramParametersWithUniforms,
      {} as WebGLRenderer
    );
    const topColor = (source: string) =>
      source.slice(
        source.indexOf("vec2 groundXZ"),
        source.indexOf("uCrackDarkness * crackMask )")
      );
    const lighting = (source: string) =>
      source.slice(source.indexOf("#include <roughnessmap_fragment>"));
    expect(topColor(ground.fragmentShader)).toContain("terrainFootprint");
    expect(topColor(shader.fragmentShader)).toBe(
      topColor(ground.fragmentShader)
    );
    expect(lighting(shader.fragmentShader)).toBe(
      lighting(ground.fragmentShader)
    );
    expect(shader.uniforms["uReliefStrength"].value).toBe(0.9);
  });

  it("carves the same recessed crack lines as the ground sphere", () => {
    const mat = createPlanetTileMaterial(sampleParams);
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

  it("carries the tile's board-frame offset as a uniform", () => {
    const offset = new Vector2(3.5, -7.25);
    const mat = createPlanetTileMaterial({
      ...sampleParams,
      boardSampleOffset: offset,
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

    const uniform = shader.uniforms["uBoardSampleOffset"];
    expect(uniform).toBeDefined();
    expect((uniform as { value: Vector2 }).value).toBe(offset);
  });

  it("projects the analytical cloud shadow in the tile's board frame", () => {
    const mat = createPlanetTileMaterial({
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
    // and the body walks the tile's board-frame position (the same varying the
    // regolith samples) along the key-light direction to the cloud shell — no
    // shadow map, no depth pass. The whole walk is gated by the shared
    // strength uniform.
    expect(shader.fragmentShader).toContain(CLOUD_SHADOW_DECL_GLSL);
    expect(shader.fragmentShader).toContain(CLOUD_SHADOW_PROJECTION_GLSL);
    expect(shader.fragmentShader).toContain(
      "if ( uCloudShadowStrength > 0.0 )"
    );
    expect(shader.uniforms["uCloudDriftRotation"]).toBeDefined();
    expect(shader.uniforms["uCloudShadowStrength"]).toBeDefined();
  });
});
