import { PropsWithChildren, FC, memo, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Quaternion, Vector3, type Group } from "three";

import { useMainMenuIntroStore } from "../../../core/stores/useMainMenuIntroStore";
import { freezeSubtree } from "../../../utils/freezeSubtree";

// The planet turns continuously — while the title screen is up AND through the
// flight and the orbiting menu — so the surface and the deployed towers read as
// rotating beneath the camera. The camera never moves during the intro (the
// stars and space stay static, see `MainMenuCamera`); once the title is
// dismissed the camera descends and then orbits, and the planet keeps turning
// underneath it, so the towers visibly rotate in the menu view where they are
// large enough to see (at title scale the board is a few pixels behind the
// logo). The spin is the planet's own motion; the camera's orbit is a separate,
// slower drift on top of it.
//
// Deliberately slow: a planet is a vast, heavy body, so a leisurely turn reads
// as mass and scale. A faster spin would read as a toy.
const PLANET_SPIN_SPEED = 0.06;

// The spin runs about the world Y: the planet's own pole, so the board stays
// fixed and the planet never wobbles around it.
const SPIN_AXIS = new Vector3(0, 1, 0);

// The intro's presentation tilt: the spin axis leans toward the camera by this
// much (radians, ~14°), so the planet turns while presenting its face to the
// viewer instead of spinning flat about its pole. The lean eases in with the
// title screen and eases back out during the intro flight (the camera's own
// motion carries the presentation once the flight starts), so the menu orbit
// keeps the plain pole spin — see `useMainMenuIntroStore.introStarted`.
const TILT_MAX_ANGLE = 0.25;
// The ease rate of the tilt weight (damp lambda): ~1.5s to ease in or out.
const TILT_EASE_LAMBDA = 1.5;

type PlanetSpinProps = PropsWithChildren<{
  // The sphere centre the tilt rotates about (one radius below the board). The
  // scene passes it in — the component itself stays free of the level's koota
  // statics so it can be tested standalone.
  planetCenter: Vector3;
}>;

export const PlanetSpin: FC<PlanetSpinProps> = memo(
  ({ children, planetCenter }) => {
    const groupRef = useRef<Group>(null);
    const angleRef = useRef(0);
    // The tilt weight: 0 = the plain pole spin, 1 = the full lean toward the
    // camera. Damped toward its target each frame instead of snapping.
    const tiltWeightRef = useRef(0);

    // Reused per-frame state: one quaternion for the spin, one for the tilt,
    // and the scratch vectors the tilt math needs — so the per-frame work is
    // allocations-free.
    const spinQuaternion = useMemo(
      () => new Quaternion().setFromAxisAngle(SPIN_AXIS, 0),
      []
    );
    const tiltQuaternion = useMemo(() => new Quaternion(), []);
    const tiltedAxis = useMemo(() => new Vector3(), []);
    const tiltAxis = useMemo(() => new Vector3(), []);
    const rotatedCenter = useMemo(() => new Vector3(), []);

    useFrame((state, delta) => {
      const group = groupRef.current;
      if (!group) return;

      const { introStarted } = useMainMenuIntroStore.getState();
      // The lean eases in while the title screen is up and eases back out once
      // the flight begins, so the hand-off to the flight is smooth.
      const tiltTarget = introStarted ? 0 : 1;
      tiltWeightRef.current +=
        (tiltTarget - tiltWeightRef.current) *
        (1 - Math.exp(-TILT_EASE_LAMBDA * delta));
      const tiltWeight = tiltWeightRef.current;

      angleRef.current += delta * PLANET_SPIN_SPEED;

      // Tip the spin axis toward the camera's azimuth: the pole leans toward
      // the viewer and the planet presents its face as it spins. The axis is
      // derived from the camera's HORIZONTAL direction (its azimuth), not the
      // view direction — at the title pose the camera sits almost exactly on
      // the spin axis (above the pole), so the view direction is ~parallel to
      // it and a cross product with it would vanish. The azimuth is well
      // defined even then, and the lean angle eases with the tilt weight, so
      // the axis settles back to the pure world-Y spin when the weight is out.
      const azimuthX = state.camera.position.x;
      const azimuthZ = state.camera.position.z;
      const azimuthLength = Math.hypot(azimuthX, azimuthZ);
      if (azimuthLength > 1e-6 && tiltWeight > 1e-4) {
        // The tilt axis is the spin axis crossed with the camera's azimuth:
        // rotating the spin axis about it tips the pole TOWARD the camera
        // (the pole moves along n × Y, which points at the camera's side).
        tiltAxis
          .set(azimuthX / azimuthLength, 0, azimuthZ / azimuthLength)
          .crossVectors(SPIN_AXIS, tiltAxis);
        tiltQuaternion.setFromAxisAngle(
          tiltAxis,
          TILT_MAX_ANGLE * tiltWeight
        );
        tiltedAxis.copy(SPIN_AXIS).applyQuaternion(tiltQuaternion);
        spinQuaternion.setFromAxisAngle(tiltedAxis, angleRef.current);
      } else {
        spinQuaternion.setFromAxisAngle(SPIN_AXIS, angleRef.current);
      }
      group.quaternion.copy(spinQuaternion);

      // Rotate about the sphere centre: the group's world transform becomes
      // T(c)·R·T(−c), i.e. quaternion R with the position c − R·c, so the
      // sphere (and the atmosphere shell around it) stay pinned at the camera's
      // target while the board rides the turn. Rotating about the board would
      // swing the whole sphere off-centre and strand the atmosphere's
      // fixed-centre haze behind it (a second, offset disc).
      rotatedCenter.copy(planetCenter).applyQuaternion(group.quaternion);
      group.position.copy(planetCenter).sub(rotatedCenter);

      // The sphere shells (Ground, PlanetVeins) freeze their own subtrees on
      // mount, which skips the per-frame world-matrix multiply — they would be
      // stranded at their initial pose while this parent turns. Re-bake the
      // frozen subtree against the new orientation every frame, so the whole
      // planet (surface, veins, board, towers) rotates as one for the lifetime
      // of the menu. Per-frame-driven objects (the projectile hook's arc roots
      // and carried lights, marked via `markDynamic`) are skipped by the
      // re-bake so their matrices keep updating.
      freezeSubtree(group);
    });

    return (
      <group ref={groupRef} name="planet-spin">
        {children}
      </group>
    );
  }
);

PlanetSpin.displayName = "PlanetSpin";
