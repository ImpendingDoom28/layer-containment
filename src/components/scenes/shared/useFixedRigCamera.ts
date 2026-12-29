import { useThree, useFrame } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { MathUtils, Vector3 } from "three";

import {
  CAMERA_EDGE_PAN_HORIZONTAL_SPEED,
  CAMERA_EDGE_PAN_ZONE_PX,
  CAMERA_FIXED_PITCH_RAD,
  CAMERA_FIXED_YAW_RAD,
  CAMERA_PAN_EDGE_MARGIN,
  CAMERA_START_HEIGHT,
  CAMERA_ZOOM_DAMP_LAMBDA,
  CAMERA_ZOOM_MAX_HEIGHT,
  CAMERA_ZOOM_MIN_HEIGHT,
  CAMERA_ZOOM_PINCH_LINE_UNITS,
  CAMERA_ZOOM_PINCH_PAGE_UNITS,
  CAMERA_ZOOM_PINCH_PIXEL_FACTOR,
  CAMERA_ZOOM_TOUCH_STRENGTH,
  CAMERA_ZOOM_WHEEL_LINE_UNITS,
  CAMERA_ZOOM_WHEEL_PAGE_UNITS,
  CAMERA_ZOOM_WHEEL_PIXEL_FACTOR,
  CAMERA_ZOOM_Z_RATIO,
} from "../../../constants/cameraControls";
import { getCameraMovesForEvent } from "../../../core/keybindings";
import type { CameraMove } from "../../../core/keybindingsConstants";
import {
  keybindingsSelector,
  useSettingsStore,
} from "../../../core/stores/useSettingsStore";
import { useReducedMotion } from "../../../core/hooks/useReducedMotion";
import { isPointerOverGameCameraBlock } from "../../../utils/isPointerOverGameCameraBlock";
import {
  resetBoardClickSuppression,
  suppressNextBoardClick,
} from "../../../utils/pinchClickSuppression";

// Reusable vectors to avoid GC pressure in useFrame.
const moveVector = new Vector3();
const edgePanVector = new Vector3();
// Screen-space pan axes in world space: `panRight` = screen right, `panUp` =
// look direction projected onto the ground (screen up).
const panRight = new Vector3();
const panUp = new Vector3();

export type FixedRigCameraOptions = {
  /** Pan speed in world units per second (keyboard and edge pan). */
  movementSpeed?: number;
  /** Locks the rig: no input is read and the frame leaves the camera alone. */
  shouldStopCamera?: boolean;
  /** The board's extent in world units (grid size * tile size); the pan clamp. */
  fieldSize?: number;
  /** The board's world-space origin (grid offset); the pan clamp. */
  fieldOffset?: number;
};

/** The rig's move-state handle: the game scene's D-pad writes through it. */
export type FixedRigCameraHandle = {
  setMove: (move: CameraMove, down: boolean) => void;
  clearMoves: () => void;
};

/**
 * The game's fixed top-down camera rig: locked pitch/yaw, WASD (or arrow) pan
 * on the ground plane, wheel/pinch zoom by camera height, and edge panning.
 * Shared by the game scene and the showcase level so both move the same way.
 *
 * The pan target (world XZ) and the zoom height are the two sources of truth;
 * the frame eases the height toward its target and re-seats the camera above
 * the target along the fixed look direction every frame.
 */
export const useFixedRigCamera = ({
  movementSpeed = 10,
  shouldStopCamera = false,
  fieldSize = 0,
  fieldOffset = 0,
}: FixedRigCameraOptions = {}) => {
  const { camera, gl } = useThree();
  const moveState = useRef({
    forward: false,
    backward: false,
    left: false,
    right: false,
  });
  const initialized = useRef(false);
  const keybindings = useSettingsStore(keybindingsSelector);
  const reducedMotion = useReducedMotion();

  // The zoom target is the single source of truth the frame eases toward; both
  // wheel and pinch paths write it.
  const panTargetRef = useRef(new Vector3(0, 0, 0));
  const zoomTargetRef = useRef(CAMERA_START_HEIGHT);
  const zoomHeightRef = useRef(CAMERA_START_HEIGHT);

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
  const handleRef = useRef<FixedRigCameraHandle>({
    setMove: () => undefined,
    clearMoves: () => undefined,
  });
  useEffect(() => {
    handleRef.current = {
      setMove: (move: CameraMove, down: boolean) => {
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
    };
    return () => {
      handleRef.current = {
        setMove: () => undefined,
        clearMoves: () => undefined,
      };
    };
  }, []);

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

      zoomTargetRef.current = Math.max(
        CAMERA_ZOOM_MIN_HEIGHT,
        Math.min(CAMERA_ZOOM_MAX_HEIGHT, zoomTargetRef.current + units)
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
      zoomTargetRef.current = Math.max(
        CAMERA_ZOOM_MIN_HEIGHT,
        Math.min(CAMERA_ZOOM_MAX_HEIGHT, pinchStartHeightRef.current / scale)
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

  useEffect(() => {
    camera.rotation.order = "YXZ";
    camera.rotation.set(CAMERA_FIXED_PITCH_RAD, CAMERA_FIXED_YAW_RAD, 0);
    // Seat the camera above/behind the board center along the fixed look
    // direction, offset = height * CAMERA_ZOOM_Z_RATIO, split by the yaw.
    panTargetRef.current.set(0, 0, 0);
    const horizontalOffset = CAMERA_START_HEIGHT * CAMERA_ZOOM_Z_RATIO;
    camera.position.set(
      Math.sin(CAMERA_FIXED_YAW_RAD) * horizontalOffset,
      CAMERA_START_HEIGHT,
      Math.cos(CAMERA_FIXED_YAW_RAD) * horizontalOffset
    );

    initialized.current = true;
  }, [camera]);

  useFrame((state, delta) => {
    if (!initialized.current || shouldStopCamera) {
      return;
    }

    // Pan input is screen-space, rotated into world XZ by the fixed yaw. Edge
    // panning ramps 0→full speed toward the screen border.
    const { forward, backward, left, right } = moveState.current;

    const yawRad = CAMERA_FIXED_YAW_RAD;
    const sinYaw = Math.sin(yawRad);
    const cosYaw = Math.cos(yawRad);
    // Re-apply the fixed rotation each frame so external nudges can't drift it.
    camera.rotation.set(CAMERA_FIXED_PITCH_RAD, yawRad, 0);
    // YXZ rig ground-projected screen axes: right = (cosYaw, 0, -sinYaw);
    // up = look direction projected onto the ground = (-sinYaw, 0, -cosYaw).
    panRight.set(cosYaw, 0, -sinYaw);
    panUp.set(-sinYaw, 0, -cosYaw);

    // Screen-space input: +x is right, +z is down (screen-up is -z).
    let screenRight = 0;
    let screenUp = 0;
    if (right) {
      screenRight += 1;
    }
    if (left) {
      screenRight -= 1;
    }
    if (forward) {
      screenUp += 1;
    }
    if (backward) {
      screenUp -= 1;
    }

    moveVector.set(0, 0, 0);
    moveVector.addScaledVector(panRight, screenRight);
    moveVector.addScaledVector(panUp, screenUp);

    const viewportWidth = state.size.width;
    const viewportHeight = state.size.height;
    const { x: pointerX, y: pointerY } = pointerRef.current;

    // The cached `pointerActiveRef` can be stale when an overlay mounts under a
    // still pointer; recheck the live block state only inside the border zones
    // so the per-frame `elementFromPoint` cost is paid only while panning.
    const inEdgeZone =
      pointerX < CAMERA_EDGE_PAN_ZONE_PX ||
      pointerX > viewportWidth - CAMERA_EDGE_PAN_ZONE_PX ||
      pointerY < CAMERA_EDGE_PAN_ZONE_PX ||
      pointerY > viewportHeight - CAMERA_EDGE_PAN_ZONE_PX;
    const pointerOverField = pointerActiveRef.current
      ? !inEdgeZone || !isPointerOverGameCameraBlock(pointerX, pointerY)
      : false;

    const edgeRampX = !pointerOverField
      ? 0
      : pointerX < CAMERA_EDGE_PAN_ZONE_PX
        ? -(CAMERA_EDGE_PAN_ZONE_PX - pointerX) / CAMERA_EDGE_PAN_ZONE_PX
        : pointerX > viewportWidth - CAMERA_EDGE_PAN_ZONE_PX
          ? (pointerX - (viewportWidth - CAMERA_EDGE_PAN_ZONE_PX)) /
            CAMERA_EDGE_PAN_ZONE_PX
          : 0;
    const edgeRampZ = !pointerOverField
      ? 0
      : pointerY < CAMERA_EDGE_PAN_ZONE_PX
        ? -(CAMERA_EDGE_PAN_ZONE_PX - pointerY) / CAMERA_EDGE_PAN_ZONE_PX
        : pointerY > viewportHeight - CAMERA_EDGE_PAN_ZONE_PX
          ? (pointerY - (viewportHeight - CAMERA_EDGE_PAN_ZONE_PX)) /
            CAMERA_EDGE_PAN_ZONE_PX
          : 0;

    // Edge ramp is screen space (z = down); boost the horizontal component,
    // then rotate into world XZ. The diagonal cap below still applies.
    const boostedEdgeRampX = edgeRampX * CAMERA_EDGE_PAN_HORIZONTAL_SPEED;
    edgePanVector.set(0, 0, 0);
    edgePanVector.addScaledVector(panRight, boostedEdgeRampX);
    edgePanVector.addScaledVector(panUp, -edgeRampZ);
    if (edgePanVector.lengthSq() > 1) {
      edgePanVector.normalize();
    }
    moveVector.add(edgePanVector);

    // Clamp (not normalize) so the edge ramp's partial magnitude survives —
    // normalizing would flatten partial edge inputs to full speed.
    if (moveVector.lengthSq() > 1) {
      moveVector.normalize();
    }
    if (moveVector.lengthSq() > 0) {
      moveVector.multiplyScalar(movementSpeed * delta);
      panTargetRef.current.add(moveVector);
    }

    // Zoom height eases toward the target; snaps under reduced motion.
    const zoomTarget = zoomTargetRef.current;
    const nextHeight = reducedMotion
      ? zoomTarget
      : MathUtils.damp(
          zoomHeightRef.current,
          zoomTarget,
          CAMERA_ZOOM_DAMP_LAMBDA,
          delta
        );
    zoomHeightRef.current = nextHeight;

    // Clamp the pan target a hair past the board edge so the rim stays visible
    // without letting the camera drift far enough to lose the grid.
    const fieldMinX = fieldOffset - CAMERA_PAN_EDGE_MARGIN;
    const fieldMaxX = fieldOffset + fieldSize + CAMERA_PAN_EDGE_MARGIN;
    const fieldMinZ = fieldOffset - CAMERA_PAN_EDGE_MARGIN;
    const fieldMaxZ = fieldOffset + fieldSize + CAMERA_PAN_EDGE_MARGIN;

    panTargetRef.current.x = Math.max(
      fieldMinX,
      Math.min(fieldMaxX, panTargetRef.current.x)
    );
    panTargetRef.current.z = Math.max(
      fieldMinZ,
      Math.min(fieldMaxZ, panTargetRef.current.z)
    );

    // Seat the camera above/behind the target along the look direction.
    const horizontalOffset = nextHeight * CAMERA_ZOOM_Z_RATIO;
    camera.position.set(
      panTargetRef.current.x + Math.sin(yawRad) * horizontalOffset,
      nextHeight,
      panTargetRef.current.z + Math.cos(yawRad) * horizontalOffset
    );
  });

  return {
    camera,
    // Read the seated rig distance without including transient feedback offsets.
    getTargetDistance: () =>
      zoomHeightRef.current * Math.hypot(1, CAMERA_ZOOM_Z_RATIO),
    /** The D-pad move handle (see `FixedRigCameraHandle`). */
    handle: handleRef.current,
    /** Dev-only seam: exposes the rig's state for Playwright/console checks. */
    bridge: {
      camera,
      getZoomTarget: () => zoomTargetRef.current,
      getPointer: () => ({ ...pointerRef.current }),
      isPointerActive: () => pointerActiveRef.current,
    },
  };
};