import {
  Euler,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
  BufferGeometry,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// One material per (color, opacity, intensity): per-enemy animation lives on
// the meshes, never on the shared material. The missing-out veil is the
// exception — a custom-shaded shell animated through its own shader uniforms.
const materialCache = new Map<string, MeshStandardMaterial>();

export const getEmissiveMaterial = (
  color: string,
  opacity: number,
  emissiveIntensity: number
): MeshStandardMaterial => {
  const key = `${color}|${opacity}|${emissiveIntensity}`;
  let material = materialCache.get(key);
  if (!material) {
    material = new MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity,
      transparent: true,
      opacity,
      depthWrite: false,
    });
    materialCache.set(key, material);
  }
  return material;
};

const _mergeM = new Matrix4();
const _mergeQ = new Quaternion();
const _mergeS = new Vector3(1, 1, 1);
const _mergeP = new Vector3();
const _mergeE = new Euler();

// Bake per-part transforms into copies of shared geometries and merge into one
// static geometry: sources are only read, temp copies are disposed, the merged
// geometry is the caller's to dispose.
export const mergeBaked = (
  parts: {
    geometry: BufferGeometry;
    position: [number, number, number];
    rotation: [number, number, number];
    scale: [number, number, number];
  }[]
): BufferGeometry => {
  const baked = parts.map(({ geometry, position, rotation, scale }) =>
    geometry
      .clone()
      .applyMatrix4(
        _mergeM.compose(
          _mergeP.set(position[0], position[1], position[2]),
          _mergeQ.setFromEuler(
            _mergeE.set(rotation[0], rotation[1], rotation[2])
          ),
          _mergeS.set(scale[0], scale[1], scale[2])
        )
      )
  );
  const merged = mergeGeometries(baked);
  baked.forEach((part) => part.dispose());
  return merged;
};
