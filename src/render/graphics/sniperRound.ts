import {
  BufferAttribute,
  Color,
  LatheGeometry,
  MeshStandardMaterial,
  Vector2,
} from "three";

// Both profiles point along +Y. The bullet starts at its tail so its full
// silhouette is visible beyond the muzzle on the launch frame.
export const sniperBulletGeometry = new LatheGeometry(
  [
    [0, 0],
    [0.082, 0],
    [0.103, 0.032],
    [0.103, 0.19],
    [0.1, 0.22],
    [0.078, 0.32],
    [0.043, 0.41],
    [0.014, 0.455],
    [0, 0.463],
  ].map(([radius, height]) => new Vector2(radius, height)),
  12
);
const position = sniperBulletGeometry.getAttribute("position");
const colors = new Float32Array(position.count * 3);
const jacket = new Color("#d7a16d");
const nose = new Color("#cdd6dd");
const rim = new Color("#6f7784");
const tint = new Color();
for (let i = 0; i < position.count; i++) {
  const y = position.getY(i);
  tint.copy(y < 0.001 ? rim : y > 0.225 ? nose : jacket);
  tint.toArray(colors, i * 3);
}
sniperBulletGeometry.setAttribute("color", new BufferAttribute(colors, 3));

export const sniperBulletMaterial = new MeshStandardMaterial({
  name: "Sniper bullet",
  vertexColors: true,
  metalness: 0.52,
  roughness: 0.32,
  emissive: "#a86030",
  emissiveIntensity: 0.35,
});

// The lip turns back inside the case to leave a dark, open mouth.
export const sniperCaseGeometry = new LatheGeometry(
  [
    [0, -0.185],
    [0.094, -0.185],
    [0.101, -0.165],
    [0.09, -0.147],
    [0.101, -0.125],
    [0.101, 0.078],
    [0.081, 0.123],
    [0.081, 0.185],
    [0.066, 0.185],
    [0.066, 0.079],
    [0.055, 0.049],
    [0, 0.045],
  ].map(([radius, height]) => new Vector2(radius, height)),
  12
);

export const sniperCaseMaterial = new MeshStandardMaterial({
  color: "#ba873f",
  emissive: "#59301b",
  emissiveIntensity: 0.32,
  metalness: 0.6,
  roughness: 0.43,
});
