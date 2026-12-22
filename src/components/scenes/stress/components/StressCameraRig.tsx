import { useFrame, useThree } from "@react-three/fiber";

/**
 * The vantage sits ~89 units out so the entire 64x64 board fits at the 40-degree
 * fov while staying inside the skybox (radius 100).
 */
const STRESS_CAMERA_POSITION: [number, number, number] = [0, 40, 80];

/** The camera is locked (`shouldStopCamera`), so GameCamera never clamps it back. */
export const StressCameraRig = () => {
  const { camera } = useThree();
  useFrame(() => {
    camera.position.set(...STRESS_CAMERA_POSITION);
    camera.lookAt(0, 0, 0);
  });
  return null;
};
