import { GLProps } from "@react-three/fiber";
import type { CSSProperties } from "react";

/** Keeps drei's Html overlays below the HUD (z-50); default drei range is [16777271, 0]. */
export const DREI_HTML_Z_INDEX_RANGE: [number, number] = [49, 0];

export const GAME_CANVAS_STYLE: CSSProperties = {
  width: "100%",
  height: "100%",
  // The game handles its own two-finger pinch (camera zoom) via pointer events;
  // without this the browser would claim the gesture as a native viewport zoom
  // and fire pointercancel, breaking the pinch. The HUD is a separate DOM layer,
  // so its controls keep their default touch behavior.
  touchAction: "none",
};

export const GAME_CANVAS_GL: GLProps = { antialias: true };

export const GAME_CANVAS_DPR: [number, number] = [1, 1.5];
