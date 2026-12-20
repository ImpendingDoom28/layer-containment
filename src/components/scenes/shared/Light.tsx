import { FC, useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Environment, Lightformer } from "@react-three/drei";
import {
  DirectionalLight,
  FogExp2,
  PCFSoftShadowMap,
  PerspectiveCamera,
} from "three";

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

// The shadow camera's ortho box is a fixed margin around the level board, so
// one 2048px shadow map covers it at ~2px per world unit — enough for the
// soft, low-detail shadows a tower defense wants without per-tile cascades.
// The margin is generous: the light sits at an angle, so the board's projection
// along the light direction is wider than the board itself.
const SHADOW_BOX_MARGIN = 8;
const SHADOW_MAP_SIZE = 2048;

// Sky cyan dimmed down from `scene-water-emissive`, so up-facing surfaces pick
// up the same tint the skybox horizon carries; the ground bounce stays a
// neutral mid-gray.
const HEMISPHERE_SKY_COLOR = "#2b6f80";
const HEMISPHERE_GROUND_COLOR = "#4a4a52";
const RIM_LIGHT_COLOR = "#7fb4ff";

// Aerial perspective: a faint horizon haze so the planet's far rim fades
// toward the sky instead of meeting it at a hard edge. Exponential fog (not
// linear) so the density stays low across the board — the play area (10–26
// units from the camera) barely tints, while the far rim (40+ units) softens
// into the sky. The color is the sky's own cyan, dimmed toward the horizon so
// it reads as distance, not a fog machine.
const FOG_COLOR = "#1d4e5c";
const FOG_DENSITY = 0.012;

// The menu's title pose floats the camera far above the planet (the whole
// sphere is framed, ~600+ units out), where a constant 0.012 exponential fog
// would haze the entire planet into a flat cyan blob — the fog only earns its
// keep as the board's horizon rim. Below this distance the board's haze is
// unchanged; from here up the density tapers to zero (the board still keeps
// its horizon rim, but the whole-planet view stays crisp).
const FOG_FADE_START_DISTANCE = 120;

// The kit's machinery materials are metallic (graphite 0.72 / machined edges
// 0.78 / base gunmetal 0.82), and a metal with no environment to reflect
// renders as a flat black blob — which is exactly how the towers and enemies
// read against the planet. This virtual light stage gives them something to
// reflect, tinted with the same palette the scene's own lighting already
// carries: the cyan sky term above (matching the hemisphere sky and the
// skybox horizon), a cool blue key from the key light's side, a dim gray
// regolith bounce below, and the rim blue behind — so the models pick up the
// world's light instead of sitting as black silhouettes on it. The stage is
// virtual (never rendered as a background) and baked once (`frames={1}`), so
// it costs one cube-camera render at mount and nothing per frame.
const ENV_KEY_COLOR = "#7fb4ff";
const ENV_SKY_COLOR = "#2b6f80";
const ENV_GROUND_COLOR = "#4a4a52";
const ENV_RIM_COLOR = "#7fb4ff";
const ENV_KEY_INTENSITY = 2.4;
const ENV_SKY_INTENSITY = 1.4;
const ENV_GROUND_INTENSITY = 0.8;
const ENV_RIM_INTENSITY = 1.1;

/**
 * Scene lighting: a hemisphere fill, the key light, and a cool rim light.
 *
 * The hemisphere light replaces a flat ambient: its cyan-tinted sky term
 * shades up-facing surfaces toward the skybox horizon while the gray ground
 * term keeps undersides neutral, so the fill has direction instead of
 * flattening everything.
 *
 * The key light is the only shadow caster. Its shadow map is a fixed-size
 * ortho box over the level board (sized from the level store's grid), so the
 * whole board is lit from one map. Real-time shadows are on by default and
 * toggleable in Settings → Quality; they are auto-disabled on software (CPU)
 * WebGL renderers (SwiftShader / llvmpipe — headless CI), where the shadow
 * pass would starve the main thread the same way a fullscreen bloom pass does.
 *
 * The rim light sits on the far side of the board from the default camera
 * and casts no shadow: it grazes the back/top edges of towers and enemies
 * with a dim cool blue, silhouetting them against the dark sky.
 *
 * The same palette is mirrored into a virtual light stage (`Environment` +
 * `Lightformer`): a one-frame cube-camera bake of emissive planes placed
 * around the board (cyan sky above, cool key from the key light's side, dim
 * regolith bounce below, rim blue behind) that becomes the scene's
 * environment map. The kit's metallic materials then reflect the world's
 * light instead of rendering as black silhouettes, so the models read as
 * machined machinery sitting on the planet rather than detached props.
 */
export const Light: FC = () => {
  const shadowsEnabled = useSettingsStore(shadowsEnabledSelector);
  const { gridSize } = useLevelStatics();
  const tileSize = useGameStore(tileSizeSelector);
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);

  // One-shot probe (memoised): the rasterizer never changes at runtime.
  const softwareRenderer = useMemo(() => isSoftwareRenderer(), []);

  // The horizon haze is attached to the scene (not a JSX element): R3F's
  // <fog> attaches by name, but an explicit attach here keeps the fog's
  // lifecycle tied to this component's mount/unmount across scene changes.
  const fogRef = useRef<FogExp2 | null>(null);
  useEffect(() => {
    const fog = new FogExp2(FOG_COLOR, FOG_DENSITY);
    scene.fog = fog;
    fogRef.current = fog;
    return () => {
      scene.fog = null;
      fogRef.current = null;
    };
  }, [scene]);

  // Taper the haze out with camera distance (see FOG_FADE_START_DISTANCE).
  useFrame(({ camera }) => {
    const fog = fogRef.current;
    if (!fog) return;
    const distance =
      camera instanceof PerspectiveCamera
        ? Math.max(camera.position.y, 0)
        : camera.position.y;
    const fade = 1 - Math.min(distance / FOG_FADE_START_DISTANCE, 1);
    fog.density = FOG_DENSITY * fade;
  });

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

  // The ortho shadow camera's projection matrix is only recomputed when the
  // camera is (re)attached, so nudge it when the board size changes — R3F
  // applies the shadow-camera-* props onto the camera, but three.js needs an
  // explicit updateProjectionMatrix() to bake them into the matrix.
  const shadowLightRef = useRef<DirectionalLight>(null);
  useEffect(() => {
    const camera = shadowLightRef.current?.shadow?.camera;
    if (camera) camera.updateProjectionMatrix();
  }, [halfExtent]);

  return (
    <>
      <Environment frames={1} resolution={64}>
        {/* Cyan sky term: the same tint the hemisphere sky and the skybox
            horizon carry, so up-facing metal picks up the world's sky. */}
        <Lightformer
          form="rect"
          position={[0, 12, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={[24, 24, 1]}
          color={ENV_SKY_COLOR}
          intensity={ENV_SKY_INTENSITY}
        />
        {/* Cool key from the key light's side, so the machinery's lit faces
            catch the same blue the rim light uses. */}
        <Lightformer
          form="rect"
          position={[10, 8, 6]}
          scale={[12, 12, 1]}
          color={ENV_KEY_COLOR}
          intensity={ENV_KEY_INTENSITY}
        />
        {/* Dim regolith bounce from below, matching the hemisphere ground
            term, so undersides are not pitch black. */}
        <Lightformer
          form="rect"
          position={[0, -10, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[24, 24, 1]}
          color={ENV_GROUND_COLOR}
          intensity={ENV_GROUND_INTENSITY}
        />
        {/* Rim blue from behind the board, the same direction as the rim
            light, so back-facing metal grazes cool instead of going black. */}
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
