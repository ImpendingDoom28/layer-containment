import type { WebGLProgramParametersWithUniforms, WebGLRenderer } from "three";
import { Vector2 } from "three";
import { describe, expect, it } from "vitest";

import { createPlanetTileMaterial } from "./planetTileMaterial";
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

    // Color terms: mottling, grain, tonal patches, specks, grit, seams.
    expect(shader.fragmentShader).toContain("terrainFbm( tp * 0.9 )");
    expect(shader.fragmentShader).toContain("terrainFbm( tp * 5.0 )");
    expect(shader.fragmentShader).toContain("uRegolithHighlight, speckle * 0.16");
    expect(shader.fragmentShader).toContain("uRegolithShadow, grit * 0.22");

    // The large-scale features the exposed ring carries — the broad tonal
    // sweep and the dark basins — so the board and the planet read as one
    // surface at disc scale.
    expect(shader.fragmentShader).toContain(
      "terrainFbm( tp * 0.05 + vec2( 2.3, 5.1 ) )"
    );
    expect(shader.fragmentShader).toContain(
      "terrainFbm( tp * 0.03 + vec2( 8.9, 1.7 ) )"
    );
    expect(shader.fragmentShader).toContain("reg *= 1.0 + broadTone * 0.8;");
    expect(shader.fragmentShader).toContain(
      "reg = mix( reg, uRegolithShadow, basin * 0.7 );"
    );

    // Roughness: a matte ground whose grain breathes the specular slightly.
    expect(shader.fragmentShader).toContain(
      "roughnessFactor *= 0.92 + 0.08 * ( 0.5 + rGrain * 0.5 );"
    );

    // Bump: two height fields tilt the normal — the coarse relief (the
    // low-frequency tone field as a height map) and the fine grain (the FBM's
    // closed-form gradient), the tilt strength riding a uniform shared with
    // the exposed ring.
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

    // The crack tint/width/darkness ride uniforms (one program for every tile).
    expect(shader.uniforms["uCrackColor"]).toBeDefined();
    expect(shader.uniforms["uCrackWidth"]).toBeDefined();
    expect(shader.uniforms["uCrackDarkness"]).toBeDefined();

    // The tile tops carry the same crack field as the ground sphere, sampled
    // in the tile's own (object) XZ, so the cracks run continuously across the
    // board rim AND turn with the planet. The field is computed once at main()
    // scope and reused by the roughness chunk (the expensive crack evaluation
    // is not paid per chunk; a finite-difference normal tilt was too costly to
    // keep under software GL).
    expect(shader.fragmentShader).toContain(
      "float crackField = planetCrackField( vPlanetWorldPos.xz * 1.6 );"
    );
    expect(shader.fragmentShader).toContain(
      "roughnessFactor = min( 1.0, roughnessFactor + smoothstep( 0.0, uCrackWidth, crackField ) * 0.06 );"
    );
    expect(shader.fragmentShader).not.toContain("crackViewGrad");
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
    expect(shader.fragmentShader).toContain(
      cloudShadowProjection(
        "vPlanetWorldPos",
        "vec3( 0.0, -uPlanetRadius - 0.2, 0.0 )"
      )
    );
    expect(shader.fragmentShader).toContain(
      "if ( uCloudShadowStrength > 0.0 )"
    );
    expect(shader.uniforms["uCloudDrift"]).toBeDefined();
    expect(shader.uniforms["uCloudShadowStrength"]).toBeDefined();
  });
});
