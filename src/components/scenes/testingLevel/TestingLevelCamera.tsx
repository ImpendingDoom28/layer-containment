import { FC, useEffect } from "react";
import { PerspectiveCamera } from "@react-three/drei";

import {
  CAMERA_FIXED_PITCH_RAD,
  CAMERA_FIXED_YAW_RAD,
  CAMERA_FOV,
  CAMERA_START_HEIGHT,
  CAMERA_ZOOM_Z_RATIO,
} from "../../../constants/cameraControls";
import { useLevelStatics } from "../../../core/hooks/useLevelStatics";
import { tileSizeSelector, useGameStore } from "../../../core/stores/useGameStore";
import { useFixedRigCamera } from "../shared/useFixedRigCamera";

// The showcase rides the game's fixed top-down rig (WASD/arrow pan, wheel and
// pinch zoom, edge panning) so inspecting assets moves the camera the same way
// the game does. The board is a flat grid at the world origin; the pan clamp
// comes from the level statics like the game's rig.
const TestingLevelCamera: FC = () => {
  const { gridSize, gridOffset } = useLevelStatics();
  const tileSize = useGameStore(tileSizeSelector);
  const { bridge } = useFixedRigCamera({
    fieldSize: gridSize * tileSize,
    fieldOffset: gridOffset,
  });

  // Dev-only seam: exposes the camera on window for Playwright/console
  // assertions; stripped from production builds.
  useEffect(() => {
    if (!import.meta.env.DEV) {
      return;
    }
    (window as unknown as { __gameCamera?: typeof bridge }).__gameCamera =
      bridge;
    return () => {
      delete (window as unknown as { __gameCamera?: unknown }).__gameCamera;
    };
  }, [bridge]);

  return (
    <PerspectiveCamera
      makeDefault
      position={[
        Math.sin(CAMERA_FIXED_YAW_RAD) *
          CAMERA_START_HEIGHT *
          CAMERA_ZOOM_Z_RATIO,
        CAMERA_START_HEIGHT,
        Math.cos(CAMERA_FIXED_YAW_RAD) *
          CAMERA_START_HEIGHT *
          CAMERA_ZOOM_Z_RATIO,
      ]}
      rotation={[CAMERA_FIXED_PITCH_RAD, CAMERA_FIXED_YAW_RAD, 0]}
      fov={CAMERA_FOV}
    />
  );
};

export { TestingLevelCamera };