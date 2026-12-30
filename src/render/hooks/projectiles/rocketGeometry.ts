import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * BRL rocket built once from primitives along local +Y (base at origin), so
 * pointing +Y at the velocity orients the nose along the flight path; every
 * rocket shares this one geometry.
 */
const ROCKET_BODY_RADIUS = 0.05;
const ROCKET_BODY_LENGTH = 0.18;
const ROCKET_NOSE_LENGTH = 0.12;
const ROCKET_FIN_LENGTH = 0.1;
const ROCKET_FIN_THICKNESS = 0.012;

export const buildRocketGeometry = (): THREE.BufferGeometry => {
  const body = new THREE.CylinderGeometry(
    ROCKET_BODY_RADIUS,
    ROCKET_BODY_RADIUS,
    ROCKET_BODY_LENGTH,
    8
  );
  body.translate(0, ROCKET_BODY_LENGTH * 0.5, 0);
  const nose = new THREE.ConeGeometry(
    ROCKET_BODY_RADIUS,
    ROCKET_NOSE_LENGTH,
    8
  );
  nose.translate(0, ROCKET_BODY_LENGTH + ROCKET_NOSE_LENGTH * 0.5, 0);
  const finLeft = new THREE.BoxGeometry(
    ROCKET_FIN_THICKNESS,
    ROCKET_FIN_LENGTH,
    ROCKET_BODY_RADIUS * 1.4
  );
  finLeft.translate(
    -ROCKET_BODY_RADIUS - ROCKET_FIN_THICKNESS * 0.5,
    ROCKET_BODY_LENGTH * 0.5,
    0
  );
  const finRight = finLeft
    .clone()
    .translate(ROCKET_BODY_RADIUS + ROCKET_FIN_THICKNESS, 0, 0);
  const merged = mergeGeometries([body, nose, finLeft, finRight], false);
  if (!merged) throw new Error("Failed to merge rocket geometry");
  return merged;
};
