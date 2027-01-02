import { type Mesh, Vector3 } from "three";

// Start distance off the surface: long enough to read as a streak, short
// enough to land in ~1s.
const COMET_START_DISTANCE = 26;
// Incoming direction in the impact's local frame (+Y = surface normal): a
// steep dive with a random bearing per strike.
const COMET_DIVE_MIN = 0.35;
const COMET_DIVE_MAX = 0.6;

export const sampleCometIncoming = (
  out = new Vector3(),
  random = Math.random
): Vector3 => {
  const up = COMET_DIVE_MIN + random() * (COMET_DIVE_MAX - COMET_DIVE_MIN);
  const horizontal = Math.sqrt(1 - up * up);
  const bearing = random() * Math.PI * 2;
  return out.set(
    Math.cos(bearing) * horizontal,
    up,
    Math.sin(bearing) * horizontal
  );
};

// Slow enough to follow across a gameplay camera, with a final acceleration.
export const animateFlight = (
  body: Mesh,
  incoming: Vector3,
  elapsed: number,
  progress: number,
  impact: number
) => {
  const distance = COMET_START_DISTANCE * (1 - progress ** 1.25);
  const collapse = Math.max(0, 1 - impact * 4);
  body.position.copy(incoming).multiplyScalar(distance);
  body.position.y += 0.38 * collapse;
  body.rotation.set(elapsed * 2.3, elapsed * 3.8, elapsed * 1.45);
  body.scale.setScalar(0.47 * collapse);
};
