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

// The spin must run about the world Y: that is the only axis passing through
// both the board's pole (the world origin) and the sphere's centre, so it is
// the only axis that keeps the board fixed and the planet from wobbling around
// it. A tilted axis would swing the sphere's centre around the fixed look-at
// target and make the whole planet limps around the board.
const SPIN_AXIS = new Vector3(0, 1, 0);

type PlanetSpinProps = PropsWithChildren;

export const PlanetSpin: FC<PlanetSpinProps> = memo(({ children }) => {
  const groupRef = useRef<Group>(null);
  const angleRef = useRef(0);
  // The axis is constant for the component's lifetime; reuse one quaternion so
  // the per-frame rotation is a single multiply, not a re-derived axis each
  // frame.
  const spinQuaternion = useMemo(
    () => new Quaternion().setFromAxisAngle(SPIN_AXIS, 0),
    []
  );

  useFrame((_state, delta) => {
    const group = groupRef.current;
    if (!group) return;
    angleRef.current += delta * PLANET_SPIN_SPEED;
    spinQuaternion.setFromAxisAngle(SPIN_AXIS, angleRef.current);
    group.quaternion.copy(spinQuaternion);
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
