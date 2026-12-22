import { PropsWithChildren, FC, memo, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Quaternion, Vector3, type Group } from "three";

import { useMainMenuIntroStore } from "../../../core/stores/useMainMenuIntroStore";
import { freezeSubtree } from "../../../utils/freezeSubtree";

// The planet turns while the title screen is up, so the surface reads as
// rotating beneath the (stationary) camera and logo. The camera itself never
// moves during the intro — the stars and space stay static (see
// `MainMenuCamera`). The spin eases to a stop the moment the player dismisses
// the title screen, so the flight descends onto a settled board.
//
// Deliberately slow: a planet is a vast, heavy body, so a leisurely turn reads
// as mass and scale. A faster spin would read as a toy.
const PLANET_SPIN_SPEED = 0.06;

// The spin must run about the world Y: that is the only axis passing through
// both the board's pole (the world origin) and the sphere's centre, so it is
// the only axis that keeps the board fixed and the planet from wobbling around
// it. The tilted-planet look comes from the title camera instead — see
// `getMenuTitleCameraPosition`: an off-axis, high camera makes the pole read as
// a lit hemisphere seen at an angle rather than a flat pole-on disk.
const SPIN_AXIS = new Vector3(0, 1, 0);

type PlanetSpinProps = PropsWithChildren;

export const PlanetSpin: FC<PlanetSpinProps> = memo(({ children }) => {
  const groupRef = useRef<Group>(null);
  const introStarted = useMainMenuIntroStore((state) => state.introStarted);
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
    if (!introStarted) {
      angleRef.current += delta * PLANET_SPIN_SPEED;
      spinQuaternion.setFromAxisAngle(SPIN_AXIS, angleRef.current);
      group.quaternion.copy(spinQuaternion);
      // The sphere shells (Ground, PlanetVeins) freeze their own subtrees on
      // mount, which skips the per-frame world-matrix multiply — they would be
      // stranded at their initial pose while this parent turns. Re-bake the
      // frozen subtree against the new orientation every frame of the spin, so
      // the whole planet (surface, veins, board) rotates as one. The menu's
      // spin subtree is small and the re-bake runs only while the title screen
      // is up; once the flight starts the spin holds its angle and stops.
      freezeSubtree(group);
    }
  });

  return (
    <group ref={groupRef} name="planet-spin">
      {children}
    </group>
  );
});

PlanetSpin.displayName = "PlanetSpin";
