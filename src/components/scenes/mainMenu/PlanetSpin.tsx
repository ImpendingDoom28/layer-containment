import { PropsWithChildren, FC, memo, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Quaternion, Vector3, type Group } from "three";

import { useMainMenuIntroStore } from "../../../core/stores/useMainMenuIntroStore";

// The planet turns while the title screen is up, so the surface reads as
// rotating beneath the (stationary) camera and logo. The camera itself never
// moves during the intro — the stars and space stay static (see
// `MainMenuCamera`). The spin eases to a stop the moment the player dismisses
// the title screen, so the flight descends onto a settled board.
const PLANET_SPIN_SPEED = 0.12;

// The spin axis is tilted ~30° off the world Y axis (toward +X), so the planet
// reads as a globe turning on an inclined axis — surface sweeping from the
// lower-left up to the upright — instead of spinning flat around a vertical
// pole. The axis is constant; only the angle about it advances.
const SPIN_AXIS_TILT_RAD = (30 * Math.PI) / 180;
const SPIN_AXIS = new Vector3(
  Math.sin(SPIN_AXIS_TILT_RAD),
  Math.cos(SPIN_AXIS_TILT_RAD),
  0
).normalize();

export const PlanetSpin: FC<PropsWithChildren> = memo(({ children }) => {
  const groupRef = useRef<Group>(null);
  const introStarted = useMainMenuIntroStore(
    (state) => state.introStarted
  );
  const angleRef = useRef(0);
  // The tilt is constant for the component's lifetime; reuse one quaternion so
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
    }
  });

  return (
    <group ref={groupRef} name="planet-spin">
      {children}
    </group>
  );
});

PlanetSpin.displayName = "PlanetSpin";
