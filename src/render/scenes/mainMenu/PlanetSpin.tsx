import { PropsWithChildren, FC, memo, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Quaternion, Vector3, type Group } from "three";

import { freezeSubtree } from "../../graphics/freezeSubtree";
import { getIntroTiltAxis, INTRO_TILT_MAX_ANGLE } from "./constants";
import { planetSpinRotation } from "./planetSpinRotation";

// The planet turns continuously — while the title screen is up AND through the
// flight and the orbiting menu — so the surface and the deployed towers read as
// rotating beneath the camera. The spin is the planet's own motion; the camera's
// flight and orbit are separate motions of their own (see `MainMenuCamera`).
//
// Deliberately slow: a planet is a vast, heavy body, so a leisurely turn reads
// as mass and scale. A faster spin would read as a toy.
const PLANET_SPIN_SPEED = 0.06;

// The spin runs about the world Y: the planet's own pole, so the board stays
// fixed and the planet never wobbles around it.
const SPIN_AXIS = new Vector3(0, 1, 0);

// The intro's presentation tilt: the spin axis leans toward the camera by
// `INTRO_TILT_MAX_ANGLE` (see `constants`), so the planet turns while presenting
// its face to the viewer instead of spinning flat about its pole. The lean is
// the planet's OWN orientation: the tilt axis is captured ONCE, from the
// camera's azimuth when the component mounts (the title pose), and stays fixed
// for the whole menu lifetime — the planet never re-orients itself for the
// camera's flight or orbit (the camera flies to the base on the tilted planet;
// see `MainMenuCamera`). The lean angle eases in with the title screen and
// stays: the planet's orientation is its own, set once and kept.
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
    // The tilt axis, captured once at mount from the title pose's camera
    // azimuth and frozen: the planet's orientation is its own, so the flight
    // and the orbit never rotate it. null until the first frame supplies the
    // camera position (or the camera sits exactly on the spin axis).
    const tiltAxisRef = useRef<Vector3 | null>(null);

    // Reused per-frame state: one quaternion for the spin, one for the tilt,
    // and the scratch vectors the tilt math needs — so the per-frame work is
    // allocations-free.
    const spinQuaternion = useMemo(
      () => new Quaternion().setFromAxisAngle(SPIN_AXIS, 0),
      []
    );
    const tiltQuaternion = useMemo(() => new Quaternion(), []);
    const tiltedAxis = useMemo(() => new Vector3(), []);
    const scratchAxis = useMemo(() => new Vector3(), []);
    const rotatedCenter = useMemo(() => new Vector3(), []);

    // Negative priority: R3F runs frame callbacks in priority order (only
    // `> 0` disables the automatic render), so this publishes the spin
    // quaternion BEFORE `MainMenuCamera` reads it in the same frame. At the
    // default priority the camera (mounted earlier) would read the PREVIOUS
    // frame's orientation — harmless at a steady 60fps, but on a stalled
    // frame (shader compile, GC, tab refocus) the planet jumps several
    // degrees in one step and the camera follows a frame late: a sudden
    // lurch against the surface, then a snap back.
    useFrame(
      (state, delta) => {
        const group = groupRef.current;
        if (!group) return;

        // The lean eases in with the title screen and stays: the planet's
        // orientation is its own, set once at mount and never re-derived from
        // the camera's later motion (the flight moves the CAMERA to the base,
        // not the planet to the camera).
        tiltWeightRef.current +=
          (1 - tiltWeightRef.current) *
          (1 - Math.exp(-TILT_EASE_LAMBDA * delta));
        const tiltWeight = tiltWeightRef.current;

        angleRef.current += delta * PLANET_SPIN_SPEED;

        // Capture the tilt axis once, from the camera's azimuth at the title
        // pose (see `getIntroTiltAxis`): the planet's orientation is its own, so
        // the axis is frozen and never re-derived from the camera's later motion.
        if (!tiltAxisRef.current) {
          tiltAxisRef.current = getIntroTiltAxis(
            scratchAxis,
            state.camera.position.x,
            state.camera.position.z
          )
            ? scratchAxis.clone()
            : null;
        }

        const tiltAxis = tiltAxisRef.current;
        if (tiltAxis && tiltWeight > 1e-4) {
          tiltQuaternion.setFromAxisAngle(
            tiltAxis,
            INTRO_TILT_MAX_ANGLE * tiltWeight
          );
          tiltedAxis.copy(SPIN_AXIS).applyQuaternion(tiltQuaternion);
          spinQuaternion.setFromAxisAngle(tiltedAxis, angleRef.current);
        } else {
          spinQuaternion.setFromAxisAngle(SPIN_AXIS, angleRef.current);
        }
        group.quaternion.copy(spinQuaternion);
        // Publish the live orientation: the camera rides the board's turn (see
        // `MainMenuCamera`), so it reads this instead of re-deriving the tilt.
        planetSpinRotation.copy(spinQuaternion);

        // Rotate about the sphere centre: the group's world transform becomes
        // T(c)·R·T(−c), i.e. quaternion R with the position c − R·c, so the
        // sphere (and the atmosphere shell around it) stay pinned at the
        // camera's target while the board rides the turn. Rotating about the
        // board would swing the whole sphere off-centre and strand the
        // atmosphere's fixed-centre haze behind it (a second, offset disc).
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
      },
      -1
    );

    return (
      <group ref={groupRef} name="planet-spin">
        {children}
      </group>
    );
  }
);

PlanetSpin.displayName = "PlanetSpin";
