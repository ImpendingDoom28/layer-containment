import { BoxGeometry, ShaderLib } from "three";
import type { WebGLProgramParametersWithUniforms, WebGLRenderer } from "three";
import { describe, expect, it } from "vitest";

import { createPathMaterial, setPathWearUV } from "./pathMaterial";
import {
  CLOUD_SHADOW_DECL_GLSL,
  CLOUD_SHADOW_PROJECTION_GLSL,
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
  vertexShader: ShaderLib.standard.vertexShader,
  fragmentShader: ShaderLib.standard.fragmentShader,
};

const sampleParams = {
  color: "#6b7280",
  highlight: "#9aa3ae",
  shadow: "#2b3138",
};

describe("createPathMaterial", () => {
  it("builds a fresh material with a program cache key shared by every path", () => {
    const a = createPathMaterial(sampleParams);
    const b = createPathMaterial({ ...sampleParams, color: "#000000" });

    expect(a).not.toBe(b);
    expect(a.customProgramCacheKey?.()).toBe("path_stone");
    // Colors ride uniforms, not program variants: one program serves the
    // whole scene regardless of the per-material color.
    expect(b.customProgramCacheKey?.()).toBe(a.customProgramCacheKey?.());
  });

  it("injects the worn-stone terms with the expected uniforms and object-space sampling", () => {
    const mat = createPathMaterial(sampleParams);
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

    // The material's own color rides the standard `diffuse` uniform; only
    // the tint extremes are custom uniforms.
    expect(shader.uniforms["uPathHighlight"]).toBeDefined();
    expect(shader.uniforms["uPathShadow"]).toBeDefined();

    // The pattern is sampled in the mesh's own (object) space so every strip
    // chunk of the merged path shares one continuous surface AND the surface
    // turns with the planet when it spins: the vertex shader carries the
    // object position, the fragment shader receives it as a varying.
    expect(shader.vertexShader).toContain("vPathWorldPos = transformed;");
    expect(shader.fragmentShader).toContain("varying vec3 vPathWorldPos;");
    expect(shader.fragmentShader).toContain("vPathWorldPos.xz");

    // The worn-stone field is the planet's shared regolith noise (the same
    // field as the tile and ground materials), inlined verbatim so the GLSL
    // and the JS port in `terrainNoise.test.ts` can never drift apart.
    expect(shader.fragmentShader).toContain(TERRAIN_NOISE_GLSL);
    for (const fn of [
      "terrainHash",
      "terrainSample",
      "terrainFbm",
      "terrainFbmGradient",
    ]) {
      expect(shader.fragmentShader).toContain(fn);
    }

    const fragment = shader.fragmentShader;
    expect(shader.vertexShader).toContain("vWear = uv;");
    expect(fragment).toContain("smoothstep( 0.5, 1.0, vWear.x )");
    expect(fragment).toContain("abs( vWear.y )");
    expect(fragment).toContain("uPathHighlight, 0.052 + 0.090 * track");
    expect(fragment).toContain("uPathShadow, 0.65 * shoulder");
    expect(fragment).toContain("footprint = terrainFootprint( pathXZ )");
    expect(fragment.match(/terrainFbmGradient\( pathXZ/g)).toHaveLength(2);
    expect(fragment).toContain(
      "roughnessFactor - 0.06 * track + 0.04 * shoulder"
    );
    expect(fragment).toContain("normal = terrainNormal( normal,");
    expect(fragment).toContain("reflectedLight.indirectSpecular *= 0.36;");
    expect(fragment.split("void main()").pop()).not.toContain(
      "planetCrackField"
    );
  });

  it("keeps wear continuous between chunks and neutral on waypoint caps", () => {
    for (const [start, end] of [
      [0, 1],
      [1, 1],
      [1, 0],
      [0, 0],
    ]) {
      const box = new BoxGeometry(0.7, 0.02, 0.85);
      const positions = box.getAttribute("position");
      const before = positions.array.slice();
      setPathWearUV(box, start, end);
      const uv = box.getAttribute("uv");
      for (let i = 0; i < positions.count; i++) {
        expect(uv.getX(i)).toBe(positions.getX(i) < 0 ? start : end);
        expect(uv.getY(i)).toBeCloseTo(positions.getZ(i) / 0.425);
      }
      expect(positions.array).toEqual(before);
      box.dispose();
    }
  });

  it("projects the shared cloud shadow on paths", () => {
    const mat = createPathMaterial({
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
    // and the body walks the strip's board-frame position (the same varying
    // the worn-stone field samples) along the key-light direction to the cloud
    // shell — no shadow map, no depth pass. The whole walk is gated by the
    // shared strength uniform.
    expect(shader.fragmentShader).toContain(CLOUD_SHADOW_DECL_GLSL);
    expect(shader.fragmentShader).toContain(CLOUD_SHADOW_PROJECTION_GLSL);
    expect(shader.fragmentShader).toContain(
      "if ( uCloudShadowStrength > 0.0 )"
    );
    expect(shader.uniforms["uCloudDriftRotation"]).toBeDefined();
    expect(shader.uniforms["uCloudShadowStrength"]).toBeDefined();
  });
});
