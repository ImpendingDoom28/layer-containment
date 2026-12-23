import { Color, Mesh, MeshBasicMaterial, type Object3D } from "three";

/**
 * Turns every mesh of `source` into a flat dark silhouette material so the
 * model reads as a darkened shape — the undiscovered-enemy look in the
 * almanac. One shared material for the whole model (a silhouette has no
 * per-part shading). Call on a clone: the source is the shared GLTF parse.
 */
export const applyDarkSilhouette = (
  source: Object3D,
  // Reads as a darkened shape against the dark almanac card while staying
  // visible (the card background is near-black).
  color = "#4b5563"
): void => {
  const silhouette = new MeshBasicMaterial({
    color: new Color(color),
    toneMapped: false,
  });
  source.traverse((obj) => {
    const mesh = obj as Mesh;
    if (!mesh.isMesh) return;
    mesh.material = silhouette;
  });
};