import { FC, memo, useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import type { TFunction } from "i18next";
import {
  CanvasTexture,
  DoubleSide,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
} from "three";

import { useTranslationInCanvas } from "../../../core/i18n/useTranslationInCanvas";
import {
  introFinishedSelector,
  introStartedSelector,
  useMainMenuIntroStore,
} from "../../../core/stores/useMainMenuIntroStore";
import { useLevelStatics } from "../../../core/hooks/useLevelStatics";
import { GAME_NAME } from "../../../constants/game";
import { getMenuTitleHeight } from "../../scenes/mainMenu/constants";

// The title text's world-space size: sized so it reads as a logo floating in
// the air (a moderate slice of the frame) rather than a wall of text, while
// still growing as the camera descends toward it.
const TEXT_PLANE_WIDTH = 120;
const TEXT_PLANE_HEIGHT = 70;
const TEXT_CANVAS_WIDTH = 2048;
const TEXT_CANVAS_HEIGHT = 1195;

// The font stack matches the DOM logo (JetBrains Mono Variable, see
// `--font-sans`), so the 3D text reads as the same typeface as the title
// screen it replaces.
const TEXT_FONT_STACK = '"JetBrains Mono Variable", monospace';

const LOGO_COLOR = "#f5f5f5";
const LOGO_ACCENT_COLOR = "#ff7a1a";
const PROMPT_COLOR = "#9ca3af";

// How long the text takes to fade in once the flight starts (the DOM logo
// hands over to it), and the height band over which it fades out as the
// camera descends through it.
const FADE_IN_SECONDS = 0.5;
const PASS_THROUGH_FADE_BAND = 60;

/**
 * Draws the title logo and the "press any key" prompt onto a canvas, which
 * becomes the plane's texture. The canvas is drawn once per language change;
 * the texture is disposed when the flight lands, so the 3D text costs nothing
 * once the camera has flown through it.
 */
const drawTitleTexture = (
  canvas: HTMLCanvasElement,
  t: TFunction<"translation", undefined>
) => {
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const [firstLine, secondLine] = GAME_NAME.split(" ");
  const centerX = canvas.width / 2;

  // The two logo lines, tracking-wide like the DOM logo.
  ctx.font = `200 210px ${TEXT_FONT_STACK}`;
  ctx.fillStyle = LOGO_COLOR;
  ctx.fillText(firstLine.toUpperCase(), centerX, 330);
  ctx.fillStyle = LOGO_ACCENT_COLOR;
  ctx.fillText(secondLine.toUpperCase(), centerX, 590);

  // The prompt below, smaller and dimmer.
  ctx.font = `400 80px ${TEXT_FONT_STACK}`;
  ctx.fillStyle = PROMPT_COLOR;
  ctx.fillText(t("menu.pressAnyKey").toUpperCase(), centerX, 880);
};

/**
 * The title text as real 3D geometry inside the canvas: a billboarded,
 * textured plane the intro camera flies through when the player dismisses the
 * title screen. It replaces the DOM overlay's fade-out — the text stays in
 * the air (world space), the camera descends through it, and once the flight
 * lands the whole mesh (and its texture, geometry, and material) is disposed
 * so it stops costing any resources.
 *
 * The plane is billboarded to face the camera every frame, so the text reads
 * correctly no matter the camera's descent angle, and it sits partway down the
 * flight path so the camera passes through it. Purely view-side,
 * raycast-disabled.
 */
export const PlanetTitleText: FC = memo(() => {
  const { radius: planetRadius } = useLevelStatics();
  const t = useTranslationInCanvas();
  const introStarted = useMainMenuIntroStore(introStartedSelector);
  const introFinished = useMainMenuIntroStore(introFinishedSelector);
  const { camera } = useThree();

  const meshRef = useRef<Mesh>(null);
  // Wall-clock time the flight started, so the fade-in is frame-rate
  // independent (mirrors MainMenuCamera's wall-clock flight timing).
  const flightStartRef = useRef<number | null>(null);

  // The plane sits partway down the flight path: high enough that the camera
  // reads it in front of the planet, low enough that the descent passes
  // through it before landing on the orbit rig.
  const textHeight = useMemo(
    () => getMenuTitleHeight(planetRadius) * 0.45,
    [planetRadius]
  );

  // The texture is drawn once (and redrawn on language change); the canvas is
  // owned by the texture and disposed with it. A non-DOM environment (the
  // vitest `node` renderer) has no canvas, so the texture stays null there.
  const texture = useMemo(() => {
    if (typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    canvas.width = TEXT_CANVAS_WIDTH;
    canvas.height = TEXT_CANVAS_HEIGHT;
    drawTitleTexture(canvas, t);
    const tex = new CanvasTexture(canvas);
    tex.colorSpace = SRGBColorSpace;
    tex.minFilter = LinearFilter;
    tex.magFilter = LinearFilter;
    return tex;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t]);

  const geometry = useMemo(
    () => new PlaneGeometry(TEXT_PLANE_WIDTH, TEXT_PLANE_HEIGHT),
    []
  );

  const material = useMemo(
    () =>
      new MeshBasicMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
      }),
    [texture]
  );

  // Free the GPU resources as soon as the flight lands (or the scene unmounts
  // first): the text has been flown through and must not keep costing memory.
  useEffect(() => {
    const dispose = () => {
      texture?.dispose();
      geometry.dispose();
      material.dispose();
    };
    if (introFinished) {
      dispose();
      return;
    }
    return dispose;
  }, [introFinished, texture, geometry, material]);

  useFrame(() => {
    const mesh = meshRef.current;
    if (!mesh) return;

    // Billboard: face the camera so the text reads correctly at any descent
    // angle. (The camera looks at the planet's centre throughout the flight,
    // so this keeps the text square to the view as it grows and passes.)
    mesh.quaternion.copy(camera.quaternion);

    if (!introStarted) {
      material.opacity = 0;
      flightStartRef.current = null;
      return;
    }
    if (flightStartRef.current === null) {
      flightStartRef.current = performance.now();
    }

    // Fade in as the DOM logo hands over, then fade out over the band the
    // camera descends through, so the pass-through reads as flying through the
    // logo rather than clipping a solid plane.
    const elapsed = (performance.now() - flightStartRef.current) / 1000;
    const fadeIn = Math.min(elapsed / FADE_IN_SECONDS, 1);
    const heightAboveText = camera.position.y - textHeight;
    const passThrough = Math.min(
      Math.max(heightAboveText / PASS_THROUGH_FADE_BAND, 0),
      1
    );
    material.opacity = fadeIn * passThrough;
  });

  if (introFinished) return null;

  return (
    <mesh
      ref={meshRef}
      name="planet-title-text"
      geometry={geometry}
      material={material}
      position={[0, textHeight, 0]}
      raycast={() => null}
    />
  );
});

PlanetTitleText.displayName = "PlanetTitleText";