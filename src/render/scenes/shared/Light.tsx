import { FC, useEffect, useMemo, useRef } from "react";
import { useThree } from "@react-three/fiber";
import { Environment, Lightformer } from "@react-three/drei";
import { DirectionalLight, PCFSoftShadowMap } from "three";

import {
  shadowsEnabledSelector,
  useSettingsStore,
} from "../../../app/stores/useSettingsStore";
import { useLevelStatics } from "../../../app/hooks/useLevelStatics";
import {
  tileSizeSelector,
  useGameStore,
} from "../../../app/stores/useGameStore";
import { isSoftwareRenderer } from "../../graphics/isSoftwareRenderer";
import {
  getKeyLightScale,
  KEY_LIGHT_POSITION,
} from "../../../game/level/planetSurfaceMapping";
import { CLOUD_SHELL_RADIUS_FACTOR } from "../../graphics/cloudShadow";

// Leave room for the board's oblique projection in the single shadow map.
const SHADOW_BOX_MARGIN = 8;
const SHADOW_MAP_SIZE = 2048;

const HEMISPHERE_SKY_COLOR = "#2b6f80";
const HEMISPHERE_GROUND_COLOR = "#4a4a52";

// The key is the only shadow caster. A low, cool light grazes the vertical
// armor facing the starting camera, with little spill onto the flat board.
export const Light: FC = () => {
  const shadowsEnabled = useSettingsStore(shadowsEnabledSelector);
  const { gridSize } = useLevelStatics();
  const tileSize = useGameStore(tileSizeSelector);
  const gl = useThree((state) => state.gl);

  // One-shot probe (memoised): the rasterizer never changes at runtime.
  const softwareRenderer = useMemo(() => isSoftwareRenderer(), []);

  // Off until the level store is populated (gridSize 0 would give a
  // degenerate, zero-size shadow camera).
  const shadowsOn = shadowsEnabled && !softwareRenderer && gridSize > 0;

  // R3F only applies gl.shadowMap on mount, so keep the renderer's shadow map
  // in sync when the setting flips at runtime (and bump needsUpdate so the
  // shadow map re-renders on re-enable).
  useEffect(() => {
    gl.shadowMap.enabled = shadowsOn;
    gl.shadowMap.type = PCFSoftShadowMap;
    gl.shadowMap.needsUpdate = true;
  }, [gl, shadowsOn]);

  const halfExtent = (gridSize * tileSize) / 2 + SHADOW_BOX_MARGIN;

  // The key light must stay ABOVE the cloud shell's top (PlanetClouds sits at
  // CLOUD_SHELL_RADIUS_FACTOR × the planet radius, whose pole is ~11.8 units up
  // on the default board) or the light ends up inside the shell. The scale is
  // computed from the shell's TOP height (getKeyLightScale) — using the shell's
  // sphere radius instead parked the light ~26x higher on the default board,
  // which inflated the shadow map's NDC bias ~26x in world units and cut every
  // contact shadow off near the casters' bases. Scale factor 1 on the default
  // board keeps the original position and far plane exactly.
  const lightScale = getKeyLightScale(
    gridSize,
    tileSize,
    CLOUD_SHELL_RADIUS_FACTOR
  );
  const lightPosition: [number, number, number] = [
    KEY_LIGHT_POSITION[0] * lightScale,
    KEY_LIGHT_POSITION[1] * lightScale,
    KEY_LIGHT_POSITION[2] * lightScale,
  ];
  const shadowCameraFar = 80 * lightScale;

  // The ortho shadow camera's projection matrix is only recomputed when the
  // camera is (re)attached, so nudge it when the board size changes — R3F
  // applies the shadow-camera-* props onto the camera, but three.js needs an
  // explicit updateProjectionMatrix() to bake them into the matrix.
  const shadowLightRef = useRef<DirectionalLight>(null);
  useEffect(() => {
    const camera = shadowLightRef.current?.shadow?.camera;
    if (camera) camera.updateProjectionMatrix();
  }, [halfExtent, shadowCameraFar]);

  return (
    <>
      {/* Broad, dim sky and ground with narrower reflections on the metal.
          The low return catches the sides of bearings and legs seen from
          above. All five panels live only in the one-frame environment bake. */}
      <Environment frames={1} resolution={64}>
        <Lightformer
          position={[0, 12, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={[24, 24, 1]}
          color={HEMISPHERE_SKY_COLOR}
          intensity={0.85}
        />
        <Lightformer
          position={[0, -10, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[24, 24, 1]}
          color="#7c91aa"
          intensity={0.52}
        />
        <Lightformer
          position={[6, 10, 7]}
          scale={[16, 5, 1]}
          color="#aecfff"
          intensity={3.2}
        />
        <Lightformer
          position={[-12, 0, 5]}
          scale={[20, 5, 1]}
          color="#98caff"
          intensity={2.7}
        />
        <Lightformer
          position={[5, -7, -8]}
          scale={[13, 4, 1]}
          color="#b3dfff"
          intensity={1.8}
        />
      </Environment>
      <hemisphereLight
        args={[HEMISPHERE_SKY_COLOR, HEMISPHERE_GROUND_COLOR, 0.55]}
      />
      <directionalLight
        ref={shadowLightRef}
        name="shadow-light"
        position={lightPosition}
        intensity={1.05}
        castShadow={shadowsOn}
        shadow-mapSize={[SHADOW_MAP_SIZE, SHADOW_MAP_SIZE]}
        shadow-camera-near={0.5}
        shadow-camera-far={shadowCameraFar}
        shadow-camera-left={-halfExtent}
        shadow-camera-right={halfExtent}
        shadow-camera-top={halfExtent}
        shadow-camera-bottom={-halfExtent}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      />
      <directionalLight
        position={[-14, 2, -5]}
        intensity={1.2}
        color="#91caff"
      />
    </>
  );
};

Light.displayName = "Light";
