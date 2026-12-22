import { FC, useEffect, useMemo, useRef } from "react";
import { useThree } from "@react-three/fiber";
import { Environment, Lightformer } from "@react-three/drei";
import { DirectionalLight, FogExp2, PCFSoftShadowMap } from "three";

import {
  shadowsEnabledSelector,
  useSettingsStore,
} from "../../../core/stores/useSettingsStore";
import { useLevelStatics } from "../../../core/hooks/useLevelStatics";
import {
  tileSizeSelector,
  useGameStore,
} from "../../../core/stores/useGameStore";
import { isSoftwareRenderer } from "../../../core/utils/isSoftwareRenderer";

// Fixed ortho box around the board: one 2048px map ≈ 2px/world unit. The margin
// is generous because the angled light's projection is wider than the board.
const SHADOW_BOX_MARGIN = 8;
const SHADOW_MAP_SIZE = 2048;

// Sky cyan dimmed from `scene-water-emissive` to match the skybox horizon.
const HEMISPHERE_SKY_COLOR = "#2b6f80";
const HEMISPHERE_GROUND_COLOR = "#4a4a52";
const RIM_LIGHT_COLOR = "#7fb4ff";

// Exponential horizon haze: low density across the board (10–26 units barely
// tints), softening the far rim (40+ units) into the sky.
const FOG_COLOR = "#1d4e5c";
const FOG_DENSITY = 0.012;

// Virtual light stage for the kit's metallic materials (metal with no
// environment renders as a flat black blob). Baked once (`frames={1}`): one
// cube-camera render at mount, nothing per frame.
const ENV_KEY_COLOR = "#7fb4ff";
const ENV_SKY_COLOR = "#2b6f80";
const ENV_GROUND_COLOR = "#4a4a52";
const ENV_RIM_COLOR = "#7fb4ff";
const ENV_KEY_INTENSITY = 2.4;
const ENV_SKY_INTENSITY = 1.4;
const ENV_GROUND_INTENSITY = 0.8;
const ENV_RIM_INTENSITY = 1.1;

/**
 * Scene lighting: hemisphere fill, key light (the only shadow caster — auto-
 * disabled on software WebGL renderers, where the shadow pass starves the main
 * thread), cool rim light, and a one-frame-baked virtual light stage so the
 * kit's metallic materials reflect the world's light instead of going black.
 */
export const Light: FC = () => {
  const shadowsEnabled = useSettingsStore(shadowsEnabledSelector);
  const { gridSize } = useLevelStatics();
  const tileSize = useGameStore(tileSizeSelector);
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);

  // Memoised: the rasterizer never changes at runtime.
  const softwareRenderer = useMemo(() => isSoftwareRenderer(), []);

  // Explicit attach (not R3F's <fog>) keeps the fog's lifecycle tied to this
  // component's mount/unmount across scene changes.
  useEffect(() => {
    const fog = new FogExp2(FOG_COLOR, FOG_DENSITY);
    scene.fog = fog;
    return () => {
      scene.fog = null;
    };
  }, [scene]);

  // gridSize 0 would give a degenerate, zero-size shadow camera.
  const shadowsOn = shadowsEnabled && !softwareRenderer && gridSize > 0;

  // R3F only applies gl.shadowMap on mount; keep it in sync on runtime flips.
  useEffect(() => {
    gl.shadowMap.enabled = shadowsOn;
    gl.shadowMap.type = PCFSoftShadowMap;
    gl.shadowMap.needsUpdate = true;
  }, [gl, shadowsOn]);

  const halfExtent = (gridSize * tileSize) / 2 + SHADOW_BOX_MARGIN;

  // three.js needs an explicit updateProjectionMatrix() to bake the changed
  // shadow-camera bounds into the matrix.
  const shadowLightRef = useRef<DirectionalLight>(null);
  useEffect(() => {
    const camera = shadowLightRef.current?.shadow?.camera;
    if (camera) camera.updateProjectionMatrix();
  }, [halfExtent]);

  return (
    <>
      <Environment frames={1} resolution={64}>
        {/* Cyan sky term, matching the hemisphere sky. */}
        <Lightformer
          form="rect"
          position={[0, 12, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={[24, 24, 1]}
          color={ENV_SKY_COLOR}
          intensity={ENV_SKY_INTENSITY}
        />
        {/* Cool key from the key light's side. */}
        <Lightformer
          form="rect"
          position={[10, 8, 6]}
          scale={[12, 12, 1]}
          color={ENV_KEY_COLOR}
          intensity={ENV_KEY_INTENSITY}
        />
        {/* Dim regolith bounce from below, so undersides aren't pitch black. */}
        <Lightformer
          form="rect"
          position={[0, -10, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[24, 24, 1]}
          color={ENV_GROUND_COLOR}
          intensity={ENV_GROUND_INTENSITY}
        />
        {/* Rim blue from behind, matching the rim light's direction. */}
        <Lightformer
          form="rect"
          position={[-6, 6, -14]}
          scale={[14, 10, 1]}
          color={ENV_RIM_COLOR}
          intensity={ENV_RIM_INTENSITY}
        />
      </Environment>
      <hemisphereLight
        args={[HEMISPHERE_SKY_COLOR, HEMISPHERE_GROUND_COLOR, 0.55]}
      />
      <directionalLight
        ref={shadowLightRef}
        name="shadow-light"
        position={[10, 16, 6]}
        intensity={1}
        castShadow={shadowsOn}
        shadow-mapSize={[SHADOW_MAP_SIZE, SHADOW_MAP_SIZE]}
        shadow-camera-near={0.5}
        shadow-camera-far={80}
        shadow-camera-left={-halfExtent}
        shadow-camera-right={halfExtent}
        shadow-camera-top={halfExtent}
        shadow-camera-bottom={-halfExtent}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      />
      <directionalLight
        position={[-6, 9, -14]}
        intensity={0.45}
        color={RIM_LIGHT_COLOR}
      />
    </>
  );
};

Light.displayName = "Light";
