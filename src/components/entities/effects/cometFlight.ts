import { Mesh, Sprite, Vector3 } from "three";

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

// Tail: a row of additive glow sprites trailing the body.
export const TAIL_SEGMENTS = 5;
const TAIL_SPACING = 0.95;
const TAIL_BASE_SCALE = 0.42;
const TAIL_BASE_OPACITY = 0.5;
// Impact flash: an additive fireball plus a faint ground ripple.
const COMET_BODY_RADIUS = 0.5;
// Flame at the body's leading (lower) tip: a core plus a warm glow.
const FLAME_CORE_SCALE = 0.4;
const FLAME_GLOW_SCALE = 0.8;

export const animateFlight = (
  incoming: Vector3,
  elapsed: number,
  flightProgress: number,
  reducedMotion: boolean,
  body: Mesh | null,
  core: Sprite | null,
  glow: Sprite | null,
  tails: (Sprite | null)[]
) => {
  if (!reducedMotion) {
    if (flightProgress < 1) {
      // Eases in (accelerates); at flightProgress 1 it is at the impact
      // point. The flame burns at the leading tip, tail streams from the rear.
      const ease = flightProgress ** 1.8;
      const distance = COMET_START_DISTANCE * (1 - ease);
      if (body) {
        body.visible = true;
        body.position.set(
          incoming.x * distance,
          incoming.y * distance,
          incoming.z * distance
        );
        // Steady tumble so facets catch the light.
        body.rotation.set(elapsed * 0.5, elapsed * 0.8, elapsed * 0.3);
        body.scale.setScalar(COMET_BODY_RADIUS);
      }
      const flicker = 0.85 + 0.15 * Math.sin(elapsed * 22);
      // Flame burns at the lower tip, flickering as it falls.
      if (core) {
        core.visible = true;
        core.position.set(
          incoming.x * (distance - COMET_BODY_RADIUS * 0.9),
          incoming.y * (distance - COMET_BODY_RADIUS * 0.9),
          incoming.z * (distance - COMET_BODY_RADIUS * 0.9)
        );
        core.scale.setScalar(FLAME_CORE_SCALE * flicker);
        core.material.opacity = 1;
      }
      if (glow) {
        glow.visible = true;
        glow.position.set(
          incoming.x * (distance - COMET_BODY_RADIUS * 0.6),
          incoming.y * (distance - COMET_BODY_RADIUS * 0.6),
          incoming.z * (distance - COMET_BODY_RADIUS * 0.6)
        );
        glow.scale.setScalar(FLAME_GLOW_SCALE * flicker);
        glow.material.opacity = 0.7 * flicker;
      }
      // Tail streams from the rock's rear: each segment sits a spacing
      // behind the previous, shrinking and fading.
      for (let index = 0; index < tails.length; index++) {
        const tail = tails[index];
        if (!tail) continue;
        const offset = COMET_BODY_RADIUS + (index + 1) * TAIL_SPACING;
        tail.visible = true;
        tail.position.set(
          incoming.x * (distance + offset),
          incoming.y * (distance + offset),
          incoming.z * (distance + offset)
        );
        const fade = (TAIL_SEGMENTS - index) / TAIL_SEGMENTS;
        tail.scale.setScalar(
          TAIL_BASE_SCALE * 1.4 * fade * (0.7 + 0.3 * flightProgress)
        );
        tail.material.opacity =
          TAIL_BASE_OPACITY * 1.3 * fade * (0.4 + 0.6 * flightProgress);
      }
    } else {
      // The instant of impact: the rock holds at the surface, flame and
      // tail are cut off.
      if (body) {
        body.visible = true;
        body.position.set(0, 0, 0);
        body.scale.setScalar(COMET_BODY_RADIUS);
      }
      if (core) core.visible = false;
      if (glow) glow.visible = false;
      for (const tail of tails) {
        if (tail) tail.visible = false;
      }
    }
  } else {
    // Reduced motion: no comet flight.
    if (body) body.visible = false;
    if (core) core.visible = false;
    if (glow) glow.visible = false;
    for (const tail of tails) {
      if (tail) tail.visible = false;
    }
  }
};
