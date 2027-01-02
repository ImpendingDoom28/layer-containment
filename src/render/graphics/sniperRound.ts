import {
  BufferAttribute,
  Color,
  LatheGeometry,
  MeshStandardMaterial,
  Vector2,
} from "three";

export const SNIPER_BULLET_LENGTH = 0.12;
export const SNIPER_BULLET_SEAT_GAP = 0.004;

// Both profiles point along +Y. The bullet origin is its tail, so it can
// sit just behind the muzzle or start its flight at the muzzle plane.
export const sniperBulletGeometry = new LatheGeometry(
  [
    [0, 0],
    [0.019, 0],
    [0.023, 0.007],
    [0.023, 0.051],
    [0.022, 0.062],
    [0.018, 0.085],
    [0.01, 0.107],
    [0.004, 0.118],
    [0, SNIPER_BULLET_LENGTH],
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
  tint.copy(y < 0.001 ? rim : y > 0.063 ? nose : jacket);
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
    [0, -0.059],
    [0.028, -0.059],
    [0.031, -0.052],
    [0.027, -0.046],
    [0.031, -0.039],
    [0.031, 0.025],
    [0.026, 0.04],
    [0.026, 0.059],
    [0.022, 0.059],
    [0.022, 0.022],
    [0.018, 0.015],
    [0, 0.014],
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
