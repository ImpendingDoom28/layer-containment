import { FC, memo, useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  BufferAttribute,
  Color,
  Group,
  MeshStandardMaterial,
} from "three";
import { TextGeometry } from "three/examples/jsm/geometries/TextGeometry.js";
import { FontLoader } from "three/examples/jsm/loaders/FontLoader.js";
import type { Font } from "three/examples/jsm/loaders/FontLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import { useTranslationInCanvas } from "../../../core/i18n/useTranslationInCanvas";
import {
  introFinishedSelector,
  introStartedSelector,
  useMainMenuIntroStore,
} from "../../../core/stores/useMainMenuIntroStore";
import { useLevelStatics } from "../../../core/hooks/useLevelStatics";
import { loadFile } from "../../../utils/fileLoader";
import { GAME_NAME } from "../../../constants/game";
import { getMenuTitleHeight } from "../../scenes/mainMenu/constants";

// The title font: JetBrains Mono instantiated at the logo's weight (200),
// converted to the three.js typeface format by `scripts/build-title-font.mjs`
// from the same `@fontsource-variable/jetbrains-mono` files the DOM uses, so
// the 3D letters are the exact same typeface as the title screen text.
const TITLE_FONT_PATH = "/fonts/jetbrains-mono-title.typeface";

// Letter sizing, in world units as fractions of the planet radius: the plane-
// era text was a 300×174 plane with 210px letters on a 2048px-wide canvas
// (≈31 world units per letter at R=400), so the 3D letters match that
// footprint to keep the same on-screen scale.
const LOGO_LINE_SIZE = 0.078;
const LOGO_TRACKING = 0.42;
const PROMPT_SIZE = 0.031;
const PROMPT_TRACKING = 0.34;

// Extrusion depth and bevel, as fractions of the letter size: enough depth for
// the letters to read as solid slabs when the camera passes close. The bevel
// chamfers each edge so the key light catches it, which breaks up the flat
// facets on the curved side walls (C, O, R …) that a pure extrusion shows.
const EXTRUDE_DEPTH = 0.16;
const BEVEL_THICKNESS = 0.022;
const BEVEL_SIZE = 0.016;
// More bevel segments = a rounder chamfer profile. The rings are smoothed by
// `smoothExtrudedNormals`, so a finer profile reads as a continuous rounded
// edge instead of a faceted band.
const BEVEL_SEGMENTS = 4;

// Curve tessellation for the glyph outlines. The round glyphs (C, O, R, S, G …)
// are quadratic curves; more segments means a finer, smoother arc once the
// normals are smoothed (see `smoothExtrudedNormals`).
const CURVE_SEGMENTS = 32;

const LOGO_COLOR = "#f5f5f5";
const LOGO_ACCENT_COLOR = "#ff7a1a";
const PROMPT_COLOR = "#9ca3af";

// Smoothstep: 0 below `edge0`, 1 above `edge1`, smooth in between.
// The distance (in world units) at which the text vanishes as the camera
// descends through it: the letters render as opaque solids, so the fade is a
// group hide/show rather than an opacity ramp, and this is the cutoff.
const PASS_THROUGH_FADE_END = 20;

// One row of extruded letters, pre-centred on x=0 with its baseline at y=0.
type TitleRow = {
  geometry: TextGeometry;
  width: number;
};

// `ExtrudeGeometry` emits non-indexed geometry with flat per-face normals, so
// the curved side walls and bevel rings of a round glyph (C, O, R …) each get
// their own flat normal and read as visible facets. Smooth the continuous
// surfaces by averaging normals across vertices that share a position AND have
// near-parallel face normals — i.e. points lying on the same smooth surface
// (a wall or a bevel ring). Vertices across a corner (cap ↔ wall, wall ↔
// bevel) have differing normals, so the crisp silhouette edges stay sharp.
const smoothExtrudedNormals = (geometry: TextGeometry): void => {
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  if (!position || !normal) return;

  const weldEpsilon = 1e-4;
  // Loose threshold (~26°): bevel rings are coarsely tessellated, so their
  // adjacent normals differ by more than a tight threshold would allow. A
  // loose cutoff lets a whole ring average into one smooth gradient; corners
  // (cap ↔ wall, wall ↔ bevel) still differ by ~90° and stay crisp.
  const dotThreshold = 0.9;
  const keyOf = (i: number) =>
    `${Math.round(position.getX(i) / weldEpsilon)}_${Math.round(
      position.getY(i) / weldEpsilon
    )}_${Math.round(position.getZ(i) / weldEpsilon)}`;

  // Group vertices by position, then split each group into clusters of
  // near-parallel normals (a position can host both a wall and a bevel-ring
  // vertex; they must not average into each other).
  const byPosition = new Map<string, number[]>();
  for (let i = 0; i < position.count; i++) {
    const key = keyOf(i);
    const bucket = byPosition.get(key);
    if (bucket) bucket.push(i);
    else byPosition.set(key, [i]);
  }

  const smoothed = new Float32Array(normal.array.length);
  for (let i = 0; i < position.count; i++) {
    smoothed[i * 3] = normal.getX(i);
    smoothed[i * 3 + 1] = normal.getY(i);
    smoothed[i * 3 + 2] = normal.getZ(i);
  }

  for (const indices of byPosition.values()) {
    if (indices.length < 2) continue;
    const clusters: number[][] = [];
    for (const i of indices) {
      const nx = normal.getX(i);
      const ny = normal.getY(i);
      const nz = normal.getZ(i);
      let placed = false;
      for (const cluster of clusters) {
        const j = cluster[0];
        const dot =
          nx * normal.getX(j) + ny * normal.getY(j) + nz * normal.getZ(j);
        if (dot > dotThreshold) {
          cluster.push(i);
          placed = true;
          break;
        }
      }
      if (!placed) clusters.push([i]);
    }
    for (const cluster of clusters) {
      if (cluster.length < 2) continue;
      let sumX = 0;
      let sumY = 0;
      let sumZ = 0;
      for (const i of cluster) {
        sumX += normal.getX(i);
        sumY += normal.getY(i);
        sumZ += normal.getZ(i);
      }
      const len = Math.hypot(sumX, sumY, sumZ) || 1;
      sumX /= len;
      sumY /= len;
      sumZ /= len;
      for (const i of cluster) {
        smoothed[i * 3] = sumX;
        smoothed[i * 3 + 1] = sumY;
        smoothed[i * 3 + 2] = sumZ;
      }
    }
  }
  geometry.setAttribute("normal", new BufferAttribute(smoothed, 3));
};

// Builds one row of extruded letters from the typeface font, one mesh per
// character so the row can be merged into a single draw-friendly geometry.
// The tracking matches the DOM logo's `tracking-[0.35em]` (0.35em of extra
// advance per letter); the row is centred on x=0, letters sit on the baseline.
const buildRow = (
  font: Font,
  text: string,
  size: number,
  tracking: number
): TitleRow | null => {
  const chars = [...text.toUpperCase()];
  if (chars.length === 0) return null;

  const scale = size / font.data.resolution;
  const geometries: TextGeometry[] = [];
  let cursor = 0;
  for (const char of chars) {
    const glyph = font.data.glyphs[char];
    if (!glyph) continue;
    if (char === " ") {
      cursor += glyph.ha * scale + tracking * size;
      continue;
    }
    const geometry = new TextGeometry(char, {
      font,
      size,
      depth: size * EXTRUDE_DEPTH,
      bevelEnabled: true,
      bevelThickness: size * BEVEL_THICKNESS,
      bevelSize: size * BEVEL_SIZE,
      bevelSegments: BEVEL_SEGMENTS,
      // Enough curve segments that the round glyphs (C, O, R, S, G …) read as
      // smooth circles at the title pose's on-screen size; 6 facets showed
      // visible polygon edges on the arcs.
      curveSegments: CURVE_SEGMENTS,
    });
    // Average the normals across each continuous surface (side walls, bevel
    // rings) so the curved glyphs shade smoothly; corners stay crisp.
    smoothExtrudedNormals(geometry);
    // `generateShapes` already places the glyph at the origin; the geometry
    // from `TextGeometry` starts at x=0, so shift it to the running cursor.
    geometry.translate(cursor, 0, 0);
    geometries.push(geometry);
    cursor += glyph.ha * scale + tracking * size;
  }
  if (geometries.length === 0) return null;

  const merged = mergeGeometries(geometries) as TextGeometry;
  geometries.forEach((geometry) => geometry.dispose());
  const width = Math.max(cursor - tracking * size, 0);
  merged.translate(-width / 2, 0, 0);
  return { geometry: merged, width };
};

/**
 * The title text as real 3D geometry inside the canvas: extruded, bevelled
 * JetBrains Mono letters that ARE the title screen — shown from the first
 * frame, in world space, over the planet. The letters have real depth, so when
 * the player dismisses the title screen the intro camera descends and flies
 * *through* them: the rows fade out over the band the camera passes through,
 * and once the flight lands the whole group (and its geometries) is disposed.
 *
 * The font is fetched asynchronously; until it arrives the text is simply not
 * drawn (the title screen stays interactive regardless).
 */
export const PlanetTitleText: FC = memo(() => {
  const { radius: planetRadius } = useLevelStatics();
  const t = useTranslationInCanvas();
  const introStarted = useMainMenuIntroStore(introStartedSelector);
  const introFinished = useMainMenuIntroStore(introFinishedSelector);
  const { camera, viewport } = useThree();

  const groupRef = useRef<Group>(null);
  const [font, setFont] = useState<Font | null>(null);

  // The rows sit partway down the flight path: high enough that the camera
  // reads them in front of the planet, low enough that the descent passes
  // through them before landing on the orbit rig.
  const textHeight = useMemo(
    () => getMenuTitleHeight(planetRadius, viewport.aspect) * 0.45,
    [planetRadius, viewport.aspect]
  );

  useEffect(() => {
    let cancelled = false;
    loadFile(TITLE_FONT_PATH).then((data) => {
      if (cancelled || !data) return;
      // `loadFile` returns the raw JSON; `FontLoader.parse` turns the typeface
      // data into the `Font` the geometry builder needs.
      setFont(new FontLoader().parse(data as never));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const rows = useMemo(() => {
    if (!font) return null;
    const size = planetRadius * LOGO_LINE_SIZE;
    const [firstLine = "", secondLine = ""] = GAME_NAME.split(" ");
    return {
      first: buildRow(font, firstLine, size, LOGO_TRACKING),
      second: buildRow(font, secondLine, size, LOGO_TRACKING),
      prompt: buildRow(
        font,
        t("menu.pressAnyKey"),
        planetRadius * PROMPT_SIZE,
        PROMPT_TRACKING
      ),
      lineHeight: size * 1.24,
      promptGap: size * 0.18,
    };
  }, [font, planetRadius, t]);

  const materials = useMemo(() => {
    if (!rows) return null;
    return {
      logo: new MeshStandardMaterial({
        color: new Color(LOGO_COLOR),
        // Transparent so the letters sort into the transparent pass *after*
        // the atmosphere shell (three renders every opaque object before any
        // transparent one, so an opaque letter would sit under the veil no
        // matter the renderOrder). `depthWrite` stays on, so the letters are
        // still solid slabs — no see-through between their own faces.
        transparent: true,
        metalness: 0.1,
        roughness: 0.55,
      }),
      accent: new MeshStandardMaterial({
        color: new Color(LOGO_ACCENT_COLOR),
        transparent: true,
        metalness: 0.1,
        roughness: 0.55,
      }),
      prompt: new MeshStandardMaterial({
        color: new Color(PROMPT_COLOR),
        transparent: true,
        metalness: 0.05,
        roughness: 0.7,
      }),
    };
  }, [rows]);

  // Free the GPU resources as soon as the flight lands (or the scene unmounts
  // first): the text has been flown through and must not keep costing memory.
  useEffect(() => {
    const dispose = () => {
      rows?.first?.geometry.dispose();
      rows?.second?.geometry.dispose();
      rows?.prompt?.geometry.dispose();
      Object.values(materials ?? {}).forEach((material) => material.dispose());
    };
    if (introFinished) {
      dispose();
      return;
    }
    return dispose;
  }, [introFinished, rows, materials]);

  useFrame(() => {
    const group = groupRef.current;
    if (!group) return;

    // Billboard: face the camera so the text reads correctly at any descent
    // angle. (The camera looks at the planet's centre throughout the flight,
    // so this keeps the text square to the view as it grows and passes.)
    group.quaternion.copy(camera.quaternion);

    if (!introStarted) {
      // The title screen: the text is fully visible from the first frame.
      group.visible = true;
      return;
    }

    // Distance-based fade: the text is fully visible while the camera is far
    // from it, then vanishes as the camera descends through it, so the
    // pass-through reads as flying through the logo rather than clipping
    // through solid letters. The letters render as opaque solids (no
    // transparency — see the material note above), so the fade is a group
    // hide/show keyed off the camera's distance rather than a per-material
    // opacity ramp; the band is wide enough that the pop is not noticeable.
    const distance = camera.position.distanceTo(group.position);
    group.visible = distance > PASS_THROUGH_FADE_END;
  });

  if (introFinished || !rows || !materials) return null;

  const { first, second, prompt, lineHeight, promptGap } = rows;
  // The block is centred on the group's origin: the two logo lines stack
  // above the prompt, the prompt below.
  const logoTop = lineHeight;
  const promptY = -lineHeight - promptGap;

  return (
    <group
      ref={groupRef}
      name="planet-title-text"
      position={[0, textHeight, 0]}
    >
      {first && (
        <mesh
          geometry={first.geometry}
          material={materials.logo}
          position={[0, logoTop, 0]}
          renderOrder={10}
          raycast={() => null}
        />
      )}
      {second && (
        <mesh
          geometry={second.geometry}
          material={materials.accent}
          position={[0, 0, 0]}
          renderOrder={10}
          raycast={() => null}
        />
      )}
      {prompt && (
        <mesh
          geometry={prompt.geometry}
          material={materials.prompt}
          position={[0, promptY, 0]}
          renderOrder={10}
          raycast={() => null}
        />
      )}
    </group>
  );
});

PlanetTitleText.displayName = "PlanetTitleText";
