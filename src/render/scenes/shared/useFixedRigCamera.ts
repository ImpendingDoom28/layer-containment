import { useThree, useFrame } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { MathUtils, Vector3 } from "three";

import {
  CAMERA_START_HEIGHT,
  CAMERA_ZOOM_MAX_HEIGHT,
  CAMERA_ZOOM_DAMP_LAMBDA,
  CAMERA_ZOOM_Z_RATIO,
} from "../../constants/cameraControls";
import { useReducedMotion } from "../../../app/hooks/useReducedMotion";
import { constrainPan, moveRig, seatRig } from "./rigMovement";
import { useRigInput } from "./useRigInput";

export type FixedRigCameraOptions = {
  /** Pan speed in world units per second (keyboard and edge pan). */
  movementSpeed?: number;
  /** Locks the rig: no input is read and the frame leaves the camera alone. */
  shouldStopCamera?: boolean;
  /** The board's extent in world units (grid size * tile size); the pan clamp. */
  fieldSize?: number;
  /** The board's world-space origin (grid offset); the pan clamp. */
  fieldOffset?: number;
  /** Stable for the lifetime of the level. Sample the canvas when seating. */
  initialView?: (
    aspect: number
  ) => { x: number; z: number; height: number } | undefined;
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
  initialView,
}: FixedRigCameraOptions = {}) => {
  const camera = useThree((state) => state.camera);
  const getState = useThree((state) => state.get);
  const {
    moveState,
    zoomTargetRef,
    zoomMaxHeightRef,
    pointerRef,
    pointerActiveRef,
    handle,
  } = useRigInput(shouldStopCamera);
  const initialized = useRef(false);
  const reducedMotion = useReducedMotion();

  // The zoom target is the single source of truth the frame eases toward; both
  // wheel and pinch paths write it.
  const panTargetRef = useRef(new Vector3(0, 0, 0));
  const zoomHeightRef = useRef(CAMERA_START_HEIGHT);

  useEffect(() => {
    camera.rotation.order = "YXZ";
    const { width, height: canvasHeight } = getState().size;
    const view = initialView?.(
      width > 0 && canvasHeight > 0 ? width / canvasHeight : 16 / 9
    );
    const height = view?.height ?? CAMERA_START_HEIGHT;
    zoomMaxHeightRef.current = Math.max(CAMERA_ZOOM_MAX_HEIGHT, height);
    zoomTargetRef.current = height;
    zoomHeightRef.current = height;
    panTargetRef.current.set(view?.x ?? 0, 0, view?.z ?? 0);
    seatRig(camera, panTargetRef.current, height);
    initialized.current = true;
  }, [camera, getState, initialView, zoomMaxHeightRef, zoomTargetRef]);

  useFrame((state, delta) => {
    if (!initialized.current || shouldStopCamera) {
      return;
    }

    moveRig(
      panTargetRef.current,
      moveState.current,
      pointerRef.current,
      pointerActiveRef.current,
      state.size.width,
      state.size.height,
      movementSpeed * delta
    );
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

    constrainPan(panTargetRef.current, fieldOffset, fieldSize);
    seatRig(camera, panTargetRef.current, nextHeight);
  });

  return {
    camera,
    // Read the seated rig distance without including transient feedback offsets.
    getTargetDistance: () =>
      zoomHeightRef.current * Math.hypot(1, CAMERA_ZOOM_Z_RATIO),
    /** The D-pad move handle (see `FixedRigCameraHandle`). */
    handle,
    /** Dev-only seam: exposes the rig's state for Playwright/console checks. */
    bridge: {
      camera,
      getZoomTarget: () => zoomTargetRef.current,
      getPointer: () => ({ ...pointerRef.current }),
      isPointerActive: () => pointerActiveRef.current,
    },
  };
};
