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

// The title text's world-space size: sized so it reads at the title pose's
// distance (the camera starts far above the planet, so the plane must be large
// to fill a comparable slice of the frame), while still growing as the camera
// descends toward it.
const TEXT_PLANE_WIDTH = 300;
const TEXT_PLANE_HEIGHT = 174;
const TEXT_CANVAS_WIDTH = 2048;
const TEXT_CANVAS_HEIGHT = 1188;

// The font stack matches the DOM logo (JetBrains Mono Variable, see
// `--font-sans`), so the 3D text reads as the same typeface as the title
// screen it replaces.
const TEXT_FONT_STACK = '"JetBrains Mono Variable", monospace';

const LOGO_COLOR = "#f5f5f5";
const LOGO_ACCENT_COLOR = "#ff7a1a";
const PROMPT_COLOR = "#9ca3af";

// Smoothstep: 0 below `edge0`, 1 above `edge1`, smooth in between.
const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = Math.min(Math.max((x - edge0) / (edge1 - edge0), 0), 1);
  return t * t * (3 - 2 * t);
};

// The band (in world units) over which the text fades out as the camera
// descends toward it: fully visible while the camera is farther than
// `PASS_THROUGH_FADE_START`, gone once it is within `PASS_THROUGH_FADE_END`.
const PASS_THROUGH_FADE_START = 90;
const PASS_THROUGH_FADE_END = 15;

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
  // The DOM logo used `tracking-[0.35em]` (0.35em of letter spacing) and the
  // prompt `tracking-[0.3em]`; match them so the 3D text reads identically.
  const logoTracking = 210 * 0.35;
  const promptTracking = 80 * 0.3;

  const [firstLine, secondLine] = GAME_NAME.split(" ");
  const centerX = canvas.width / 2;

  // The two logo lines, tracking-wide like the DOM logo.
  ctx.font = `200 210px ${TEXT_FONT_STACK}`;
  ctx.fillStyle = LOGO_COLOR;
  drawTrackedText(ctx, firstLine.toUpperCase(), centerX, 330, logoTracking);
  ctx.fillStyle = LOGO_ACCENT_COLOR;
  drawTrackedText(ctx, secondLine.toUpperCase(), centerX, 590, logoTracking);

  // The prompt below, smaller and dimmer.
  ctx.font = `400 80px ${TEXT_FONT_STACK}`;
  ctx.fillStyle = PROMPT_COLOR;
  drawTrackedText(ctx, t("menu.pressAnyKey").toUpperCase(), centerX, 880, promptTracking);
};

// Draws text with per-character letter spacing (the canvas has no
// `letterSpacing` in older browsers, and the DOM logo's tracking is the point
// of the look), centred on `x`.
const drawTrackedText = (
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  tracking: number
) => {
  const widths = [...text].map((ch) => ctx.measureText(ch).width);
  const total = widths.reduce((sum, w) => sum + w, 0) + tracking * (text.length - 1);
  let cursor = x - total / 2;
  [...text].forEach((ch, i) => {
    ctx.fillText(ch, cursor + widths[i] / 2, y);
    cursor += widths[i] + tracking;
  });
};

/**
 * The title text as real 3D geometry inside the canvas: a billboarded,
 * textured plane that IS the title screen — shown from the first frame, in
 * world space, over the planet. When the player dismisses the title screen the
 * intro camera descends and flies through it; the text fades out over the band
 * the camera passes through, and once the flight lands the whole mesh (and its
 * texture, geometry, and material) is disposed so it stops costing resources.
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

  // The memo above draws before the web font has necessarily loaded, so the
  // first pass can fall back to the generic monospace. Redraw once JetBrains
  // Mono is ready so the 3D text uses the exact same typeface as the DOM logo
  // did (the font is loaded via `@fontsource-variable/jetbrains-mono`).
  useEffect(() => {
    if (!texture || typeof document === "undefined") return;
    const canvas = texture.image as HTMLCanvasElement;
    let cancelled = false;
    document.fonts
      .load(`200 100px "JetBrains Mono Variable"`)
      .then(() => {
        if (cancelled) return;
        drawTitleTexture(canvas, t);
        texture.needsUpdate = true;
      })
      .catch(() => {
        // Font unavailable: the monospace fallback already drawn stays.
      });
    return () => {
      cancelled = true;
    };
  }, [texture, t]);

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
      // The title screen: the text is fully visible from the first frame.
      material.opacity = 1;
      return;
    }

    // Distance-based fade: the text is fully visible while the camera is far
    // from it, then fades out as the camera descends through it, so the
    // pass-through reads as flying through the logo rather than clipping a
    // solid plane. Keyed off the camera's distance (not wall-clock time), so it
    // tracks the actual geometry of the pass-through at any frame rate.
    // (The camera starts ~195 units above the plane and lands ~160 below it,
    // so the fade band sits in the middle of the descent.)
    const distance = camera.position.distanceTo(mesh.position);
    material.opacity = smoothstep(
      PASS_THROUGH_FADE_END,
      PASS_THROUGH_FADE_START,
      distance
    );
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