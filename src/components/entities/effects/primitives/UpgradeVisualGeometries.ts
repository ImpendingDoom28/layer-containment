import {
  ExtrudeGeometry,
  PlaneGeometry,
  RingGeometry,
  Shape,
  SphereGeometry,
  type BufferGeometry,
} from "three";

/**
 * Shared unit-size geometries for the physical enemy upgrade effects, all centered
 * on the origin and scaled per enemy at the mesh level.
 */

const buildShieldShape = (): Shape => {
  const s = new Shape();
  s.moveTo(0, 0.5);
  s.lineTo(0.48, 0.38);
  s.quadraticCurveTo(0.48, 0.05, 0.42, -0.15);
  s.quadraticCurveTo(0.3, -0.38, 0, -0.5);
  s.quadraticCurveTo(-0.3, -0.38, -0.42, -0.15);
  s.quadraticCurveTo(-0.48, 0.05, -0.48, 0.38);
  s.lineTo(0, 0.5);
  return s;
};

const extrudedShield = new ExtrudeGeometry(buildShieldShape(), {
  depth: 0.14,
  bevelEnabled: false,
});
extrudedShield.translate(0, 0, -0.07);

export const SHIELD_PLATE_GEOMETRY: BufferGeometry = extrudedShield;
export const GLOW_SHELL_GEOMETRY: BufferGeometry = new SphereGeometry(1, 10, 8);

// The outer radius is the unit radius the mesh is scaled by, so the band stays a
// crisp stripe at every tier; particles rise from its circumference.
export const REGEN_RING_GEOMETRY: BufferGeometry = new RingGeometry(
  0.92,
  1.0,
  96
);
REGEN_RING_GEOMETRY.rotateX(-Math.PI / 2);

export const STRAP_PLANE_GEOMETRY: BufferGeometry = new PlaneGeometry(1, 1);
