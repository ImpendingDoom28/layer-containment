import { PropsWithChildren, FC, memo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type { Group } from "three";

import { useMainMenuIntroStore } from "../../../core/stores/useMainMenuIntroStore";

// The planet turns slowly around its pole while the title screen is up, so the
// surface reads as rotating beneath the (stationary) camera and logo. The
// camera itself never moves during the intro — the stars and space stay static
// (see `MainMenuCamera`). The spin eases to a stop the moment the player
// dismisses the title screen, so the flight descends onto a settled board.
const PLANET_SPIN_SPEED = 0.05;

export const PlanetSpin: FC<PropsWithChildren> = memo(({ children }) => {
  const groupRef = useRef<Group>(null);
  const introStarted = useMainMenuIntroStore(
    (state) => state.introStarted
  );
  const angleRef = useRef(0);

  useFrame((_state, delta) => {
    const group = groupRef.current;
    if (!group) return;
    if (!introStarted) {
      angleRef.current += delta * PLANET_SPIN_SPEED;
      group.rotation.y = angleRef.current;
    }
  });

  return (
    <group ref={groupRef} name="planet-spin">
      {children}
    </group>
  );
});

PlanetSpin.displayName = "PlanetSpin";