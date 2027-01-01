import {
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  type Color,
} from "three";

import { emissiveMaterialProps } from "./emissiveMaterial";
import { PARTICLE_SPHERE_05_GEOMETRY } from "./sharedEffectAssets";

// The dense replay peaked at 504 simultaneous spheres. 640 leaves room for
// another 16 full bursts; the primary rings have their own draw path.
export const BURST_PARTICLE_CAPACITY = 640;

export const createBurstParticleBatch = (
  capacity = BURST_PARTICLE_CAPACITY
) => {
  // This geometry owns its instanced alpha buffer and GPU disposal.
  const geometry = PARTICLE_SPHERE_05_GEOMETRY.clone();
  const alpha = new InstancedBufferAttribute(
    new Float32Array(capacity),
    1
  ).setUsage(DynamicDrawUsage);
  geometry.setAttribute("effectAlpha", alpha);

  const material = new MeshStandardMaterial(
    emissiveMaterialProps(0xffffff, 0.8, 1)
  );
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = `
      attribute float effectAlpha;
      varying float vEffectAlpha;
      ${shader.vertexShader.replace(
        "#include <color_vertex>",
        "#include <color_vertex>\nvEffectAlpha = effectAlpha;"
      )}
    `;
    shader.fragmentShader = `
      varying float vEffectAlpha;
      ${shader.fragmentShader
        .replace(
          "#include <color_fragment>",
          "#include <color_fragment>\ndiffuseColor.a *= vEffectAlpha;"
        )
        .replace(
          "#include <emissivemap_fragment>",
          "#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vColor.rgb;"
        )}
    `;
  };

  const mesh = new InstancedMesh(geometry, material, capacity);
  const colors = new InstancedBufferAttribute(
    new Float32Array(capacity * 3),
    3
  ).setUsage(DynamicDrawUsage);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.instanceColor = colors;
  mesh.name = "burst-particles";
  mesh.count = 0;
  // The board positions change each frame and an empty initial batch has no bounds.
  mesh.frustumCulled = false;
  mesh.raycast = () => undefined;

  const translation = new Matrix4();
  let used = 0;
  let dropped = 0;

  return {
    mesh,
    beginFrame: () => {
      used = 0;
      dropped = 0;
    },
    add: (x: number, y: number, z: number, color: Color, opacity: number) => {
      if (used === capacity) {
        dropped++;
        return;
      }
      mesh.setMatrixAt(used, translation.makeTranslation(x, y, z));
      mesh.setColorAt(used, color);
      alpha.setX(used, opacity);
      used++;
    },
    endFrame: () => {
      mesh.count = used;
      if (import.meta.env.DEV) mesh.userData["dropped"] = dropped;
      if (used === 0) return;
      mesh.instanceMatrix.needsUpdate = true;
      colors.needsUpdate = true;
      alpha.needsUpdate = true;
    },
    dispose: () => {
      mesh.count = 0;
      mesh.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
};
