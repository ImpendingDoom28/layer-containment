import { FC } from "react";
import { OrbitControls, PerspectiveCamera } from "@react-three/drei";

// The testing board is a flat 20×20 grid sitting at the planet's north pole
// (world origin, y ≈ 0). This camera frames the whole board from above and to
// the side, with OrbitControls so it can be orbited and zoomed to inspect any
// asset. Right-drag (or two-finger drag on touch) pans the view freely across
// the board — the controls' default pan binding — so the whole showcase is
// reachable without orbiting around it first.
const CAMERA_POSITION: [number, number, number] = [0, 20, 24];
const CAMERA_TARGET: [number, number, number] = [0, 0, 0];
const CAMERA_FOV = 50;

export const TestingLevelCamera: FC = () => {
  return (
    <>
      <PerspectiveCamera
        makeDefault
        position={CAMERA_POSITION}
        fov={CAMERA_FOV}
      />
      <OrbitControls
        makeDefault
        target={CAMERA_TARGET}
        maxPolarAngle={Math.PI / 2 - 0.05}
        minDistance={2}
        maxDistance={90}
        enableDamping
        dampingFactor={0.12}
        // Free movement: wheel zooms toward the pointer, right-drag pans, and
        // middle-drag dollies (the OrbitControls defaults) — the board is an
        // inspection tool, not a fixed-rig game camera.
        zoomToCursor
        panSpeed={1.2}
      />
    </>
  );
};
