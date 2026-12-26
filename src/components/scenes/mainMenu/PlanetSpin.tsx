import { PropsWithChildren, FC, memo, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  MathUtils,
  Quaternion,
  Vector3,
  type Group,
  type PerspectiveCamera,
} from "three";

import { useLevelStatics } from "../../../core/hooks/useLevelStatics";
import { tileSizeSelector, useGameStore } from "../../../core/stores/useGameStore";
import { introSpinVariant } from "../../../core/flags/introSpinVariant";
import { useMainMenuIntroStore } from "../../../core/stores/useMainMenuIntroStore";
import {
  getPlanetRadius,
  getPlanetSphereMeshPositionY,
} from "../../../utils/planetSurfaceMapping";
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

// Comparison variants for the intro screen (see `introSpinVariant`), picked
// with `?spin=tumble|tilt|screen`. All of them run only while the intro is up
// (title screen + flight) and ease out once the flight lands, so the menu
// orbit keeps the plain pole spin. The extra motion is slow on purpose — the
// base spin is already leisurely.
//
// The `tumble` and `tilt` variants turn the planet about its SPHERE CENTRE (one
// radius below the board), not about the board: rotating about the board would
// swing the whole sphere off-centre and strand the atmosphere's fixed-centre
// haze behind it (a second, offset disc). The centre-relative composition
// (`position = c − R·c`, `quaternion = R`) keeps the sphere — and the
// atmosphere shell around it — pinned at the camera's target while the board
// and the surface features ride the turn, which is what a real tumbling/tilting
// planet does. The `screen` variant rolls about the camera's line-of-sight
// axis, which at the title pose is the world Y axis itself (the camera looks
// straight down the pole), so it reads like the base spin at a different speed.
const EXTRA_SPIN_SPEED = 0.04;
const SCREEN_SPIN_SPEED = 0.05;
// The tilt variant's maximum axis lean, in radians (~20°): enough to present
// the planet's equatorial face to the camera without the board swinging too
// far off the screen centre.
const TILT_MAX_ANGLE = 0.35;
// The ease rate of the variant weight (damp lambda): ~1.5s to fade in or out.
const VARIANT_EASE_LAMBDA = 1.5;

type PlanetSpinProps = PropsWithChildren;

export const PlanetSpin: FC<PlanetSpinProps> = memo(({ children }) => {
  const groupRef = useRef<Group>(null);
  const angleRef = useRef(0);
  // The accumulated extra roll of the `tumble`/`screen` variants; scaled by
  // the variant weight so the ease-out is smooth (the angle resets once the
  // weight is fully out, where the applied amount is already ~0).
  const rollAngleRef = useRef(0);
  // The variant weight: 0 = the plain pole spin, 1 = the full variant motion.
  // Damped toward its target each frame instead of snapping.
  const weightRef = useRef(0);

  // The level's statics give the planet radius, which places the sphere centre
  // the variants rotate about.
  const { gridSize } = useLevelStatics();
  const tileSize = useGameStore(tileSizeSelector);
  const planetRadius = getPlanetRadius(gridSize, tileSize);
  const planetCenter = useMemo(
    () => new Vector3(0, getPlanetSphereMeshPositionY(planetRadius), 0),
    [planetRadius]
  );

  // Reused per-frame state: one quaternion for the spin, one for the extra
  // roll, and the scratch vectors the variant math needs — so the per-frame
  // work is allocations-free.
  const spinQuaternion = useMemo(
    () => new Quaternion().setFromAxisAngle(SPIN_AXIS, 0),
    []
  );
  const rollQuaternion = useMemo(() => new Quaternion(), []);
  const tiltQuaternion = useMemo(() => new Quaternion(), []);
  const tiltedAxis = useMemo(() => new Vector3(), []);
  const rollAxis = useMemo(() => new Vector3(), []);
  const viewDirection = useMemo(() => new Vector3(), []);
  const cameraAzimuth = useMemo(() => new Vector3(), []);
  const tiltAxis = useMemo(() => new Vector3(), []);
  const rotatedCenter = useMemo(() => new Vector3(), []);

  useFrame((state, delta) => {
    const group = groupRef.current;
    if (!group) return;

    const introFinished = useMainMenuIntroStore.getState().introFinished;
    const variantActive = introSpinVariant !== "none" && !introFinished;
    weightRef.current = MathUtils.damp(
      weightRef.current,
      variantActive ? 1 : 0,
      VARIANT_EASE_LAMBDA,
      delta
    );
    const weight = weightRef.current;

    angleRef.current += delta * PLANET_SPIN_SPEED;

    const camera = state.camera as PerspectiveCamera;
    // The planet → camera direction (the title pose looks straight down the
    // +Y axis from above the pole, so this is ~+Y during the intro).
    viewDirection.copy(camera.position).normalize();

    let usesCentrePivot = false;

    if (introSpinVariant === "tilt") {
      // Tip the spin axis toward the camera's azimuth: the pole leans toward
      // the viewer and the planet presents its equatorial face as it spins.
      // The tilt angle eases with the variant weight, so the axis settles back
      // to the pure world-Y spin after the flight.
      cameraAzimuth.set(viewDirection.x, 0, viewDirection.z);
      if (cameraAzimuth.lengthSq() > 1e-6) {
        cameraAzimuth.normalize();
        tiltAxis.crossVectors(SPIN_AXIS, cameraAzimuth).normalize();
        tiltQuaternion.setFromAxisAngle(tiltAxis, TILT_MAX_ANGLE * weight);
        tiltedAxis.copy(SPIN_AXIS).applyQuaternion(tiltQuaternion);
        spinQuaternion.setFromAxisAngle(tiltedAxis, angleRef.current);
      } else {
        spinQuaternion.setFromAxisAngle(SPIN_AXIS, angleRef.current);
      }
      group.quaternion.copy(spinQuaternion);
      usesCentrePivot = true;
    } else {
      spinQuaternion.setFromAxisAngle(SPIN_AXIS, angleRef.current);

      if (
        weight > 0 &&
        (introSpinVariant === "tumble" || introSpinVariant === "screen")
      ) {
        // `tumble` rolls about the camera's screen-right axis, so the planet's
        // face rolls outward toward the viewer; `screen` rolls about the
        // camera's line-of-sight axis, so the surface turns within the screen.
        if (introSpinVariant === "tumble") {
          rollAxis.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
          rollAngleRef.current += delta * EXTRA_SPIN_SPEED * weight;
        } else {
          rollAxis.copy(viewDirection);
          rollAngleRef.current += delta * SCREEN_SPIN_SPEED * weight;
        }
        rollQuaternion.setFromAxisAngle(
          rollAxis,
          rollAngleRef.current * weight
        );
        // World-space composition: spin first (local), then the extra roll on
        // top of it.
        group.quaternion.copy(rollQuaternion).multiply(spinQuaternion);
        usesCentrePivot = introSpinVariant === "tumble";
      } else {
        group.quaternion.copy(spinQuaternion);
      }
      if (weight < 0.001) rollAngleRef.current = 0;
    }

    if (usesCentrePivot) {
      // Rotate about the sphere centre: the group's world transform becomes
      // T(c)·R·T(−c), i.e. quaternion R with the position c − R·c, so the
      // sphere (and the atmosphere shell around it) stay pinned at the camera's
      // target while the board rides the turn.
      rotatedCenter
        .copy(planetCenter)
        .applyQuaternion(group.quaternion);
      group.position.copy(planetCenter).sub(rotatedCenter);
    } else {
      // Pivot on the board (the group's origin): the board and the towers stay
      // pinned at the screen centre (the camera's look-at) while the planet
      // turns beneath them.
      group.position.set(0, 0, 0);
    }

    // The sphere shells (Ground, PlanetVeins) freeze their own subtrees on
    // mount, which skips the per-frame world-matrix multiply — they would be
    // stranded at their initial pose while this parent turns. Re-bake the
    // frozen subtree against the new orientation every frame, so the whole
    // planet (surface, veins, board, towers) rotates as one for the lifetime of
    // the menu. Per-frame-driven objects (the projectile hook's arc roots and
    // carried lights, marked via `markDynamic`) are skipped by the re-bake so
    // their matrices keep updating.
    freezeSubtree(group);
  });

  return (
    <group ref={groupRef} name="planet-spin">
      {children}
    </group>
  );
});

PlanetSpin.displayName = "PlanetSpin";