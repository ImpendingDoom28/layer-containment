import { PropsWithChildren, FC, memo, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Quaternion, Vector3, type Group } from "three";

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

// The roll's angular speed: slower than the Y spin, so the roll reads as a
// gentle secondary motion instead of competing with the spin.
const PLANET_ROLL_SPEED = 0.018;

type PlanetSpinProps = PropsWithChildren;

export const PlanetSpin: FC<PlanetSpinProps> = memo(({ children }) => {
  const groupRef = useRef<Group>(null);
  const angleRef = useRef(0);
  const rollRef = useRef(0);
  // Reused per-frame state: the roll axis (outward from the camera) and one
  // quaternion per axis, so the per-frame rotation is a couple of multiplies.
  const rollAxis = useMemo(() => new Vector3(0, 0, 1), []);
  const spinQuaternion = useMemo(
    () => new Quaternion().setFromAxisAngle(SPIN_AXIS, 0),
    []
  );
  const rollQuaternion = useMemo(
    () => new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 0),
    []
  );
  // Scratch quaternion for the combined rotation.
  const combinedQuaternion = useMemo(() => new Quaternion(), []);

  useFrame((state, delta) => {
    const group = groupRef.current;
    if (!group) return;
    angleRef.current += delta * PLANET_SPIN_SPEED;
    rollRef.current += delta * PLANET_ROLL_SPEED;
    // The roll axis points outward from the camera — from the board (the
    // look-at target, the world origin) toward the camera — so it is the axis
    // out of the screen at the viewer. It tracks the camera, so the roll is
    // always a roll in the screen plane: the top of the globe slides one way,
    // the bottom the other — the counterclockwise roll the menu's rotation
    // icon shows, as seen from the camera. At the title pose (the camera
    // straight above the pole) it coincides with the spin's pole and the roll
    // folds into the spin; once the camera descends to the menu rig it becomes
    // a true in-screen roll.
    rollAxis.copy(state.camera.position).normalize();
    spinQuaternion.setFromAxisAngle(SPIN_AXIS, angleRef.current);
    rollQuaternion.setFromAxisAngle(rollAxis, rollRef.current);
    // Roll first (about the camera-outward axis, in the world frame), then the
    // Y spin about the (rolled) pole.
    combinedQuaternion.copy(rollQuaternion).multiply(spinQuaternion);
    group.quaternion.copy(combinedQuaternion);
    // Pivot on the board (the group's origin): the board and the towers stay
    // pinned at the screen centre (the camera's look-at) while the planet
    // rolls beneath them.
    group.position.set(0, 0, 0);
    // The sphere shells (Ground, PlanetVeins) freeze their own subtrees on
    // mount, which skips the per-frame world-matrix multiply — they would be
    // stranded at their initial pose while this parent turns. Re-bake the
    // frozen subtree against the new orientation every frame, so the whole
    // planet (surface, veins, board, towers) rotates as one for the lifetime of
    // the menu.
    freezeSubtree(group);
  });

  return (
    <group ref={groupRef} name="planet-spin">
      {children}
    </group>
  );
});

PlanetSpin.displayName = "PlanetSpin";
