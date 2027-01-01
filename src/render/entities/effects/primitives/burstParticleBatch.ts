import {
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  OctahedronGeometry,
  Quaternion,
  Vector3,
  MeshStandardMaterial,
  type Color,
} from "three";

import { emissiveMaterialProps } from "./emissiveMaterial";

// The dense replay peaked at 504 particles. The primary shapes have their own draw path.
export const BURST_PARTICLE_CAPACITY = 640;

export const createBurstParticleBatch = (
  capacity = BURST_PARTICLE_CAPACITY
) => {
  // This geometry owns its instanced alpha buffer and GPU disposal.
  const geometry = new OctahedronGeometry(1);
  const alpha = new InstancedBufferAttribute(
    new Float32Array(capacity),
    1
  ).setUsage(DynamicDrawUsage);
  geometry.setAttribute("effectAlpha", alpha);

  const material = new MeshStandardMaterial({
    ...emissiveMaterialProps(0xffffff, 0.72, 1),
    flatShading: true,
    roughness: 0.78,
  });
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

  const transform = new Matrix4();
  const translation = new Vector3();
  const identity = new Quaternion();
  const defaultScale = new Vector3(0.05, 0.05, 0.05);
  let used = 0;
  let dropped = 0;

  return {
    mesh,
    beginFrame: () => {
      used = 0;
      dropped = 0;
    },
    add: (
      x: number,
      y: number,
      z: number,
      color: Color,
      opacity: number,
      orientation = identity,
      scale = defaultScale
    ) => {
      if (used === capacity) {
        dropped++;
        return;
      }
      mesh.setMatrixAt(
        used,
        transform.compose(translation.set(x, y, z), orientation, scale)
      );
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
