import { useThree } from "@react-three/fiber";
import { useEffect, useRef, useMemo } from "react";

import {
  CAMERA_START_HEIGHT,
  CAMERA_ZOOM_MAX_HEIGHT,
  CAMERA_ZOOM_PINCH_LINE_UNITS,
  CAMERA_ZOOM_PINCH_PAGE_UNITS,
  CAMERA_ZOOM_PINCH_PIXEL_FACTOR,
  CAMERA_ZOOM_TOUCH_STRENGTH,
  CAMERA_ZOOM_WHEEL_LINE_UNITS,
  CAMERA_ZOOM_WHEEL_PAGE_UNITS,
  CAMERA_ZOOM_WHEEL_PIXEL_FACTOR,
} from "../../constants/cameraControls";
import { getCameraMovesForEvent } from "../../../app/keybindings";
import type { CameraMove } from "../../../app/keybindingsConstants";
import {
  keybindingsSelector,
  useSettingsStore,
} from "../../../app/stores/useSettingsStore";
import { isPointerOverGameCameraBlock } from "../../../app/isPointerOverGameCameraBlock";
import {
  resetBoardClickSuppression,
  suppressNextBoardClick,
} from "../../../app/pinchClickSuppression";
import { clampZoom } from "./rigMovement";

/** The rig's move-state handle: the game scene's D-pad writes through it. */
export type FixedRigCameraHandle = {
  setMove: (move: CameraMove, down: boolean) => void;
  clearMoves: () => void;
};

export const useRigInput = (shouldStopCamera: boolean) => {
  const gl = useThree((state) => state.gl);
  const moveState = useRef({
    forward: false,
    backward: false,
    left: false,
    right: false,
  });
  const keybindings = useSettingsStore(keybindingsSelector);
  const zoomTargetRef = useRef(CAMERA_START_HEIGHT);
  const zoomMaxHeightRef = useRef(CAMERA_ZOOM_MAX_HEIGHT);
  // Pointer position (client px) the edge-pan direction derives from.
  const pointerRef = useRef({ x: 0, y: 0 });
  // False while the pointer sits over a camera-block area or left the window.
  const pointerActiveRef = useRef(false);

  // Two active pointers and the camera height at pinch start.
  const pinchPointersRef = useRef<Map<number, { x: number; y: number }>>(
    new Map()
  );
  const pinchStartDistanceRef = useRef(0);
  const pinchStartHeightRef = useRef(CAMERA_START_HEIGHT);
  const isPinchingRef = useRef(false);
  // When a blocked pinch resumes, the reference is rebased so movement made
  // while blocked is not applied.
  const pinchWasBlockedRef = useRef(false);

  // The D-pad handle: the game scene subscribes `TOUCH_CAMERA_MOVE` and writes
  // through it. Cleared when the rig locks (the pad can hide mid-hold).
  const handle = useMemo<FixedRigCameraHandle>(
    () => ({
      setMove: (move, down) => {
        moveState.current[move] = down;
      },
      clearMoves: () => {
        moveState.current = {
          forward: false,
          backward: false,
          left: false,
          right: false,
        };
      },
    }),
    []
  );
  useEffect(() => {
    if (shouldStopCamera) {
      moveState.current = {
        forward: false,
        backward: false,
        left: false,
        right: false,
      };
      return;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      for (const move of getCameraMovesForEvent(keybindings, e, "down")) {
        moveState.current[move] = true;
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      for (const move of getCameraMovesForEvent(keybindings, e, "up")) {
        moveState.current[move] = false;
      }
    };

    // A key released while the window is unfocused (tab switch) never delivers
    // its `keyup`, so the move would stay active and keep panning; drop every
    // held move on blur instead.
    const handleBlur = () => {
      moveState.current = {
        forward: false,
        backward: false,
        left: false,
        right: false,
      };
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", handleBlur);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", handleBlur);
    };
  }, [shouldStopCamera, keybindings]);

  // All wheel events zoom, including the macOS trackpad pinch (arrives as a
  // wheel event with `ctrlKey` set). Deltas land on the zoom target; the frame
  // eases the height toward it.
  useEffect(() => {
    const handleWheel = (e: WheelEvent) => {
      if (
        shouldStopCamera ||
        isPointerOverGameCameraBlock(e.clientX, e.clientY)
      ) {
        return;
      }
      e.preventDefault();

      const isPinch = e.ctrlKey;
      const pixelFactor = isPinch
        ? CAMERA_ZOOM_PINCH_PIXEL_FACTOR
        : CAMERA_ZOOM_WHEEL_PIXEL_FACTOR;
      const lineUnits = isPinch
        ? CAMERA_ZOOM_PINCH_LINE_UNITS
        : CAMERA_ZOOM_WHEEL_LINE_UNITS;
      const pageUnits = isPinch
        ? CAMERA_ZOOM_PINCH_PAGE_UNITS
        : CAMERA_ZOOM_WHEEL_PAGE_UNITS;

      // Lower height = zoomed in; scrolling up (negative deltaY) lowers the
      // target, so no negation.
      let units = 0;
      if (e.deltaMode === WheelEvent.DOM_DELTA_LINE) {
        units = e.deltaY * lineUnits;
      } else if (e.deltaMode === WheelEvent.DOM_DELTA_PAGE) {
        units = e.deltaY * pageUnits;
      } else {
        units = e.deltaY * pixelFactor;
      }

      zoomTargetRef.current = clampZoom(
        zoomTargetRef.current + units,
        zoomMaxHeightRef.current
      );
    };

    window.addEventListener("wheel", handleWheel, { passive: false });
    return () => window.removeEventListener("wheel", handleWheel);
  }, [shouldStopCamera]);

  // Two pointers drive the camera height by their distance ratio; the pinch
  // engages only on the second finger so placement taps are never swallowed.
  // Pointer capture keeps the track alive when a finger slips off the canvas.
  useEffect(() => {
    const canvas = gl.domElement;

    const pointers = pinchPointersRef.current;

    const handlePointerDown = (e: PointerEvent) => {
      if (e.pointerType !== "touch" || shouldStopCamera) {
        return;
      }
      // Clear stale pinch-release suppression so the next deliberate tap
      // places instead of being swallowed.
      if (!isPinchingRef.current) {
        resetBoardClickSuppression();
      }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinchStartDistanceRef.current = Math.hypot(a.x - b.x, a.y - b.y);
        pinchStartHeightRef.current = zoomTargetRef.current;
        isPinchingRef.current = true;
        pinchWasBlockedRef.current = false;
        canvas.setPointerCapture(e.pointerId);
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) {
        return;
      }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!isPinchingRef.current || pointers.size < 2) {
        return;
      }
      e.preventDefault();
      // Skip the zoom write while either finger rides a camera-block area, but
      // keep tracking and the release suppression armed.
      const [a, b] = [...pointers.values()];
      if (
        isPointerOverGameCameraBlock(a.x, a.y) ||
        isPointerOverGameCameraBlock(b.x, b.y)
      ) {
        pinchWasBlockedRef.current = true;
        return;
      }
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchStartDistanceRef.current < 1e-6) {
        return;
      }
      // Rebase the reference so movement made while blocked is not applied.
      if (pinchWasBlockedRef.current) {
        pinchStartDistanceRef.current = distance;
        pinchStartHeightRef.current = zoomTargetRef.current;
        pinchWasBlockedRef.current = false;
        return;
      }
      const ratio = distance / pinchStartDistanceRef.current;
      // Pinching out (ratio > 1) zooms in, so the height divides by the scale.
      const scale = Math.pow(ratio, CAMERA_ZOOM_TOUCH_STRENGTH);
      zoomTargetRef.current = clampZoom(
        pinchStartHeightRef.current / scale,
        zoomMaxHeightRef.current
      );
    };

    const handlePointerEnd = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) {
        if (isPinchingRef.current) {
          if (e.type === "pointercancel") {
            // Cancelled gesture: no release click reaches the board, so clear
            // pending suppression instead of arming it.
            resetBoardClickSuppression();
          } else {
            // The pinch's pointerup must not land as a placement click.
            suppressNextBoardClick();
          }
        }
        isPinchingRef.current = false;
      }
    };

    canvas.addEventListener("pointerdown", handlePointerDown);
    canvas.addEventListener("pointermove", handlePointerMove, {
      passive: false,
    });
    canvas.addEventListener("pointerup", handlePointerEnd);
    canvas.addEventListener("pointercancel", handlePointerEnd);

    return () => {
      canvas.removeEventListener("pointerdown", handlePointerDown);
      canvas.removeEventListener("pointermove", handlePointerMove);
      canvas.removeEventListener("pointerup", handlePointerEnd);
      canvas.removeEventListener("pointercancel", handlePointerEnd);
      pointers.clear();
      isPinchingRef.current = false;
    };
  }, [gl, shouldStopCamera]);

  // Edge pan tracks the pointer; touch is ignored (the D-pad covers mobile).
  // A pointer over a camera-block area or that left the window deactivates pan.
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") {
        return;
      }
      pointerActiveRef.current = !isPointerOverGameCameraBlock(
        e.clientX,
        e.clientY
      );
      pointerRef.current = { x: e.clientX, y: e.clientY };
    };

    const handlePointerLeave = () => {
      pointerActiveRef.current = false;
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("blur", handlePointerLeave);
    document.addEventListener("mouseleave", handlePointerLeave);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("blur", handlePointerLeave);
      document.removeEventListener("mouseleave", handlePointerLeave);
    };
  }, []);

  return {
    moveState,
    zoomTargetRef,
    zoomMaxHeightRef,
    pointerRef,
    pointerActiveRef,
    handle,
  };
};
