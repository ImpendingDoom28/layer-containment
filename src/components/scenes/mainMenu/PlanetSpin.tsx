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
const PLANET_SPIN_SPEED = 0.12;

// The spin runs around the world Y axis through the planet's centre. The sphere
// shells (Ground, PlanetVeins) are centred on the world Y axis, so a Y rotation
// turns them about their own axis and the sphere's centre stays put (no wobble).
// The board sits on that same axis, so it rotates about the pole too. A tilted
// axis would swing the sphere's centre around the fixed look-at target and make
// the whole planet wobble, so the axis stays upright.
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
