import type { WebGLProgramParametersWithUniforms, WebGLRenderer } from "three";
import { Group, Mesh, MeshStandardMaterial, MeshBasicMaterial } from "three";
import { describe, expect, it } from "vitest";

import {
  CLOUD_SHADOW_DECL_GLSL,
  applyCloudShadowToObject,
  cloudShadowProjection,
  cloudShadowUniforms,
  restoreCloudShadowOnClones,
} from "./cloudShadow";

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
 #include <color_fragment>`,
};

const compileHook = (material: MeshStandardMaterial): ShaderStub => {
  const shader: ShaderStub = {
    uniforms: { ...minimalShaderForHook.uniforms },
    vertexShader: minimalShaderForHook.vertexShader,
    fragmentShader: minimalShaderForHook.fragmentShader,
  };
  const onBeforeCompile = material.onBeforeCompile;
  if (onBeforeCompile == null) {
    throw new Error("expected onBeforeCompile");
  }
  onBeforeCompile(
    shader as WebGLProgramParametersWithUniforms,
    {} as WebGLRenderer
  );
  return shader;
};

describe("applyCloudShadowToObject", () => {
  it("is a no-op without a planet radius, leaving the materials untouched", () => {
    const material = new MeshStandardMaterial();
    const mesh = new Mesh(undefined, material);
    const group = new Group();
    group.add(mesh);

    applyCloudShadowToObject(group);
    applyCloudShadowToObject(group, 0);
    applyCloudShadowToObject(group, -5);

    // No injection, no cloning: the shared material keeps its identity.
    expect(mesh.material).toBe(material);
    // The default no-op's source rides the cache key — not our constant.
    expect(material.customProgramCacheKey()).toBe(
      MeshStandardMaterial.prototype.onBeforeCompile.toString()
    );
  });

  it("clones each standard material per-instance and injects the projection", () => {
    const shared = new MeshStandardMaterial();
    const mesh = new Mesh(undefined, shared);
    const group = new Group();
    group.add(mesh);

    applyCloudShadowToObject(group, 20);

    // The shared parse is never mutated — the clone is what gets injected, so
    // the HUD previews and every other consumer of the URL stay unshaded.
    expect(mesh.material).not.toBe(shared);
    expect(shared.onBeforeCompile.toString()).toBe(
      MeshStandardMaterial.prototype.onBeforeCompile.toString()
    );
    expect(mesh.material).toBeInstanceOf(MeshStandardMaterial);

    const shadowed = mesh.material as MeshStandardMaterial;
    // One program for every cloud-shadowed model: the GLSL is identical across
    // instances, so a constant cache key keeps the scene on a single compile.
    expect(shadowed.customProgramCacheKey()).toBe("cloud_shadow_model");

    // The board scalars land in the shared uniform objects the shell writes.
    expect(cloudShadowUniforms.uPlanetRadius.value).toBe(20);
    expect(cloudShadowUniforms.uCloudShellRadius.value).toBeCloseTo(
      20 * 1.03,
      6
    );

    const shader = compileHook(shadowed);
    expect(shader.vertexShader).toContain("varying vec3 vCloudWorldPos;");
    expect(shader.vertexShader).toContain(
      "vCloudWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;"
    );
    expect(shader.fragmentShader).toContain(CLOUD_SHADOW_DECL_GLSL);
    expect(shader.fragmentShader).toContain(
      cloudShadowProjection(
        "vCloudWorldPos",
        "vec3( 0.0, -uPlanetRadius - 0.2, 0.0 )"
      )
    );
    // The module-singleton uniforms are bound by reference, so the shell's
    // per-frame drift and on/off gate reach the model without a copy.
    expect(shader.uniforms["uCloudDrift"]).toBe(cloudShadowUniforms.uCloudDrift);
    expect(shader.uniforms["uCloudShadowStrength"]).toBe(
      cloudShadowUniforms.uCloudShadowStrength
    );
  });

  it("leaves non-standard materials alone", () => {
    const basic = new MeshBasicMaterial();
    const mesh = new Mesh(undefined, basic);
    const group = new Group();
    group.add(mesh);

    applyCloudShadowToObject(group, 20);

    expect(mesh.material).toBe(basic);
  });

  it("is idempotent per material instance", () => {
    const material = new MeshStandardMaterial();
    const mesh = new Mesh(undefined, material);
    const group = new Group();
    group.add(mesh);

    applyCloudShadowToObject(group, 20);
    const first = mesh.material;
    // The idle rigs clone materials post-prepare; re-applying must not wrap an
    // already-owned material a second time (double injection would double the
    // shadow and chain the hook onto itself).
    restoreCloudShadowOnClones(group, 20);
    expect(mesh.material).toBe(first);
  });

  it("re-injects materials cloned after the initial pass (idle-rig clones)", () => {
    const material = new MeshStandardMaterial();
    const mesh = new Mesh(undefined, material);
    const group = new Group();
    group.add(mesh);

    applyCloudShadowToObject(group, 20);
    // Simulate an idle rig: `Material.copy` drops `onBeforeCompile`, so the
    // rig's clone carries no injection and must be re-wrapped.
    const clone = material.clone();
    mesh.material = clone;
    expect(clone.onBeforeCompile.toString()).toBe(
      MeshStandardMaterial.prototype.onBeforeCompile.toString()
    );

    restoreCloudShadowOnClones(group, 20);

    expect(mesh.material).toBe(clone);
    expect((mesh.material as MeshStandardMaterial).customProgramCacheKey()).toBe(
      "cloud_shadow_model"
    );
    const shader = compileHook(mesh.material as MeshStandardMaterial);
    expect(shader.fragmentShader).toContain(CLOUD_SHADOW_DECL_GLSL);
  });
});