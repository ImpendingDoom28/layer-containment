import { useThree, useFrame } from "@react-three/fiber";
import { useQueryFirst } from "koota/react";
import { useEffect, useRef } from "react";
import {
  MathUtils,
  PerspectiveCamera as ThreePerspectiveCamera,
  Vector3,
} from "three";
import type { Camera } from "three";
import { PerspectiveCamera } from "@react-three/drei";
import { useLevelStatics } from "../../../core/hooks/useLevelStatics";
import {
  tileSizeSelector,
  useGameStore,
} from "../../../core/stores/useGameStore";
import { gameEvents } from "../../../utils/eventEmitter";
import { isPointerOverGameCameraBlock } from "../../../utils/isPointerOverGameCameraBlock";
import {
  resetBoardClickSuppression,
  suppressNextBoardClick,
} from "../../../utils/pinchClickSuppression";
import { isBase } from "../../../core/ecs/traits/base";
import { GameEvent } from "../../../core/types/enums/events";
import type { UiActionDeniedData } from "../../../core/types/game";
import {
  MS_PER_SECOND,
  UI_ACTION_DENIED_CAMERA_SHAKE_AMPLITUDE,
  UI_ACTION_DENIED_CAMERA_SHAKE_DURATION_MS,
  UI_ACTION_DENIED_CAMERA_SHAKE_FREQ_X,
  UI_ACTION_DENIED_CAMERA_SHAKE_FREQ_Y,
  UI_ACTION_DENIED_CAMERA_SHAKE_FREQ_Z,
  UI_ACTION_DENIED_CAMERA_SHAKE_SCALE_XZ,
  UI_ACTION_DENIED_CAMERA_SHAKE_SCALE_Y,
} from "../../../constants/uiActionDeniedFeedback";
import {
  CAMERA_PUNCH_REFERENCE_DISTANCE,
  CAMERA_PUNCH_REFERENCE_FOV_DEG,
  CAMERA_PUNCH_BASE_DAMAGE_AMPLITUDE,
  CAMERA_PUNCH_BASE_DAMAGE_DURATION_MS,
  CAMERA_PUNCH_COMET_IMPACT_AMPLITUDE,
  CAMERA_PUNCH_COMET_IMPACT_DURATION_MS,
  CAMERA_PUNCH_EXPLOSION_AMPLITUDE,
  CAMERA_PUNCH_EXPLOSION_DURATION_MS,
  CAMERA_PUNCH_ORIGIN,
} from "../../../constants/cameraPunch";
import {
  PAUSE_FOV_TIGHTEN,
  PAUSE_FOV_DAMP_LAMBDA,
} from "../../../constants/pauseVisuals";
import {
  CAMERA_EDGE_PAN_ZONE_PX,
  CAMERA_FIXED_PITCH_RAD,
  CAMERA_FIXED_YAW_RAD,
  CAMERA_FOV,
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
  CAMERA_EDGE_PAN_HORIZONTAL_SPEED,
} from "../../../constants/cameraControls";
import { getCameraMovesForEvent } from "../../../core/keybindings";
import type { CameraMove } from "../../../core/keybindingsConstants";
import {
  keybindingsSelector,
  useSettingsStore,
} from "../../../core/stores/useSettingsStore";
import { useReducedMotion } from "../../../core/hooks/useReducedMotion";
import { useBaseHealth } from "../../../core/hooks/useBaseHealth";
import {
  flatCombatPointToWorldPosition,
  getPlanetRadius,
} from "../../../utils/planetSurfaceMapping";

// Reusable vectors to avoid GC pressure in useFrame
const moveVector = new Vector3();
const edgePanVector = new Vector3();
// Screen-space pan axes in world space: `panRight` = screen right, `panUp` =
// look direction projected onto the ground (screen up).
const panRight = new Vector3();
const panUp = new Vector3();

type PunchState = {
  amplitude: number;
  durationMs: number;
  remainingMs: number;
  /** Unit vector toward the event; the kick pulls the camera along it. */
  direction: Vector3;
};

const createIdlePunch = (): PunchState => ({
  amplitude: 0,
  durationMs: 0,
  remainingMs: 0,
  direction: new Vector3(),
});

// The on-screen size of a world-unit camera offset shrinks with distance and
// grows with a wider fov, so the punch amplitudes (tuned on the old ~25-unit
// rig at 40°) scale by this factor to keep the same visible kick at any zoom.
const punchScale = (camera: Camera, distance: number): number => {
  const fov =
    camera instanceof ThreePerspectiveCamera
      ? camera.fov
      : CAMERA_FOV;
  return (
    (distance / CAMERA_PUNCH_REFERENCE_DISTANCE) *
    (Math.tan((fov * Math.PI) / 360) /
      Math.tan((CAMERA_PUNCH_REFERENCE_FOV_DEG * Math.PI) / 360))
  );
};

type GameCameraProps = {
  movementSpeed?: number;
  shouldStopCamera: boolean;
  paused: boolean;
};

export const GameCamera = ({
  movementSpeed = 10,
  shouldStopCamera,
  paused,
}: GameCameraProps) => {
  const { gridSize, gridOffset } = useLevelStatics();
  const tileSize = useGameStore(tileSizeSelector);

  const { camera, gl } = useThree();
  const moveState = useRef({
    forward: false,
    backward: false,
    left: false,
    right: false,
  });
  const initialized = useRef(false);
  const shakeOffsetRef = useRef(new Vector3());
  const shakeRemainingMsRef = useRef(0);
  // One pending punch at a time: a new event replaces the decaying one.
  const punchRef = useRef<PunchState>(createIdlePunch());
  const punchOffsetRef = useRef(new Vector3());
  const fovRef = useRef(CAMERA_FOV);
  const keybindings = useSettingsStore(keybindingsSelector);
  const reducedMotion = useReducedMotion();

  // Fixed top-down rig: pans the target (world XZ) and zooms height only, so
  // orientation is set once. The zoom target is the single source of truth the
  // frame eases toward; both wheel and pinch paths write it.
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

  // HUD denial shake is DOM-side (`HudAnimationSystem`); camera adds its own.
  useEffect(() => {
    const unsubscribe = gameEvents.on<UiActionDeniedData>(
      GameEvent.UI_ACTION_DENIED,
      (data) => {
        if (!data) {
          return;
        }
        if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
          shakeRemainingMsRef.current =
            UI_ACTION_DENIED_CAMERA_SHAKE_DURATION_MS;
        }
      }
    );
    return unsubscribe;
  }, []);

  // Micro punches reuse the denied-shake decay at smaller amplitude; skipped
  // under `prefers-reduced-motion`.
  const baseHealth = useBaseHealth();
  const base = useQueryFirst(isBase);
  // Baseline tracked per base entity: a restart removes the old base before the
  // new one spawns, and that drop to 0 is not a hit.
  const lastBaseIdRef = useRef<number | undefined>(undefined);
  const lastBaseHealthRef = useRef(0);
  const baseId = base?.id();

  // Maps a flat-field (x, z) onto the planet surface; no position falls back to
  // the field center (straight up on a spherical field).
  const flatToWorld = (
    data: { worldPosition?: { x: number; z: number } } | undefined
  ): Vector3 => {
    const origin = data?.worldPosition ?? CAMERA_PUNCH_ORIGIN;
    return flatCombatPointToWorldPosition(
      origin.x,
      origin.z,
      0.15,
      getPlanetRadius(gridSize, tileSize)
    );
  };

  const startPunch = (
    amplitude: number,
    durationMs: number,
    target: Vector3
  ) => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    const current = camera.position;
    const dx = target.x - current.x;
    const dy = target.y - current.y;
    const dz = target.z - current.z;
    const len = Math.hypot(dx, dy, dz);
    const punch = punchRef.current;
    // Scale so the kick's on-screen size matches the old ~25-unit rig tuning
    // at any zoom/fov.
    const distance = camera.position.distanceTo(panTargetRef.current);
    punch.amplitude = amplitude * punchScale(camera, distance);
    punch.durationMs = durationMs;
    punch.remainingMs = durationMs;
    if (len < 1e-6) {
      punch.direction.set(0, 0, 0);
    } else {
      punch.direction.set(dx / len, dy / len, dz / len);
    }
  };

  // Explosion/comet punches are view-driven, so they stay on the event bus;
  // the base-damage punch is world state and is driven from the world below.
  useEffect(() => {
    const onExplosion = (data: {
      worldPosition?: { x: number; z: number };
    }) => {
      startPunch(
        CAMERA_PUNCH_EXPLOSION_AMPLITUDE,
        CAMERA_PUNCH_EXPLOSION_DURATION_MS,
        flatToWorld(data)
      );
    };

    const onCometImpact = (data: {
      worldPosition?: { x: number; z: number };
    }) => {
      startPunch(
        CAMERA_PUNCH_COMET_IMPACT_AMPLITUDE,
        CAMERA_PUNCH_COMET_IMPACT_DURATION_MS,
        flatToWorld(data)
      );
    };

    const unsubscribeExplosion = gameEvents.on(
      GameEvent.PROJECTILE_EXPLOSION,
      onExplosion
    );
    const unsubscribeCometImpact = gameEvents.on(
      GameEvent.COMET_IMPACT,
      onCometImpact
    );
    return () => {
      unsubscribeExplosion();
      unsubscribeCometImpact();
      punchRef.current = createIdlePunch();
      camera.position.sub(punchOffsetRef.current);
      punchOffsetRef.current.set(0, 0, 0);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, gridSize, tileSize]);

  // Base-damage punch: health is world state, detected as a drop in the
  // reactive `baseHealth` (like `HUDBaseDamageFlash`). Re-baseline without a
  // punch when the base entity changes/disappears; punch only on a decrease.
  useEffect(() => {
    if (
      !base ||
      lastBaseIdRef.current !== baseId ||
      baseHealth >= lastBaseHealthRef.current
    ) {
      lastBaseIdRef.current = baseId;
      lastBaseHealthRef.current = baseHealth;
      return;
    }
    lastBaseHealthRef.current = baseHealth;
    startPunch(
      CAMERA_PUNCH_BASE_DAMAGE_AMPLITUDE,
      CAMERA_PUNCH_BASE_DAMAGE_DURATION_MS,
      flatToWorld(undefined)
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, baseHealth, camera, gridSize, tileSize]);

  // Mobile D-pad holds/releases camera moves through the event emitter; only
  // wired while the mobile scheme is active.
  useEffect(() => {
    const handleTouchMove = (data: { move: CameraMove; down: boolean }) => {
      if (!data || shouldStopCamera) {
        return;
      }
      moveState.current[data.move] = data.down;
    };

    const unsubscribe = gameEvents.on(
      GameEvent.TOUCH_CAMERA_MOVE,
      handleTouchMove
    );
    return () => {
      unsubscribe();
      // Clear flags in case the pad hides while a button is still held.
      moveState.current = {
        forward: false,
        backward: false,
        left: false,
        right: false,
      };
    };
  }, [shouldStopCamera]);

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

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, [shouldStopCamera, keybindings]);

  // All wheel events zoom, including the macOS trackpad pinch (arrives as a
  // wheel event with `ctrlKey` set). Deltas land on the zoom target; the frame
  // eases the height toward it.
  useEffect(() => {
    const handleWheel = (e: WheelEvent) => {
      if (shouldStopCamera || isPointerOverGameCameraBlock(e.clientX, e.clientY)) {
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
        Math.min(
          CAMERA_ZOOM_MAX_HEIGHT,
          zoomTargetRef.current + units
        )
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
        Math.min(
          CAMERA_ZOOM_MAX_HEIGHT,
          pinchStartHeightRef.current / scale
        )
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

  // Dev-only seam: exposes the camera on window for Playwright/console
  // assertions; stripped from production builds.
  useEffect(() => {
    if (!import.meta.env.DEV) {
      return;
    }
    const bridge = {
      camera,
      getZoomTarget: () => zoomTargetRef.current,
      getPointer: () => ({ ...pointerRef.current }),
      isPointerActive: () => pointerActiveRef.current,
    };
    (window as unknown as { __gameCamera?: typeof bridge }).__gameCamera =
      bridge;
    return () => {
      delete (window as unknown as { __gameCamera?: unknown }).__gameCamera;
    };
  }, [camera]);

  // Pause tightens the fov; separate from the movement frame so it runs even
  // when the camera is locked. Reduced motion snaps instead of animating.
  useFrame((_, delta) => {
    const target = paused
      ? CAMERA_FOV - PAUSE_FOV_TIGHTEN
      : CAMERA_FOV;
    const next = reducedMotion
      ? target
      : MathUtils.damp(fovRef.current, target, PAUSE_FOV_DAMP_LAMBDA, delta);
    if (Math.abs(next - fovRef.current) < 0.001) {
      return;
    }
    fovRef.current = next;
    if (camera instanceof ThreePerspectiveCamera) {
      camera.fov = next;
      camera.updateProjectionMatrix();
    }
  });

  useFrame((state, delta) => {
    if (!initialized.current || shouldStopCamera) {
      return;
    }

    camera.position.sub(shakeOffsetRef.current);
    camera.position.sub(punchOffsetRef.current);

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
    const fieldSize = gridSize * tileSize;
    const fieldMinX = gridOffset - CAMERA_PAN_EDGE_MARGIN;
    const fieldMaxX = gridOffset + fieldSize + CAMERA_PAN_EDGE_MARGIN;
    const fieldMinZ = gridOffset - CAMERA_PAN_EDGE_MARGIN;
    const fieldMaxZ = gridOffset + fieldSize + CAMERA_PAN_EDGE_MARGIN;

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
      panTargetRef.current.x +
        Math.sin(yawRad) * horizontalOffset,
      nextHeight,
      panTargetRef.current.z +
        Math.cos(yawRad) * horizontalOffset
    );

    const decMs = delta * MS_PER_SECOND;

    const shakeMs = shakeRemainingMsRef.current;
    if (shakeMs > 0) {
      shakeRemainingMsRef.current = Math.max(0, shakeMs - decMs);
      const fade = shakeMs / UI_ACTION_DENIED_CAMERA_SHAKE_DURATION_MS;
      const distance = camera.position.distanceTo(panTargetRef.current);
      const amp =
        UI_ACTION_DENIED_CAMERA_SHAKE_AMPLITUDE *
        fade *
        punchScale(camera, distance);
      const t = state.clock.elapsedTime;
      shakeOffsetRef.current.set(
        Math.sin(t * UI_ACTION_DENIED_CAMERA_SHAKE_FREQ_X) *
          amp *
          UI_ACTION_DENIED_CAMERA_SHAKE_SCALE_XZ,
        Math.sin(t * UI_ACTION_DENIED_CAMERA_SHAKE_FREQ_Y) *
          amp *
          UI_ACTION_DENIED_CAMERA_SHAKE_SCALE_Y,
        Math.cos(t * UI_ACTION_DENIED_CAMERA_SHAKE_FREQ_Z) *
          amp *
          UI_ACTION_DENIED_CAMERA_SHAKE_SCALE_XZ
      );
    } else {
      shakeOffsetRef.current.set(0, 0, 0);
    }

    // Micro punch: a directional kick toward the event that fades out, so it
    // reads as a hit rather than a drift.
    const punch = punchRef.current;
    if (punch.remainingMs > 0) {
      punch.remainingMs = Math.max(0, punch.remainingMs - decMs);
      const fade =
        punch.durationMs > 0 ? punch.remainingMs / punch.durationMs : 0;
      const amp = punch.amplitude * fade;
      punchOffsetRef.current.set(
        punch.direction.x * amp,
        punch.direction.y * amp,
        punch.direction.z * amp
      );
    } else {
      punchOffsetRef.current.set(0, 0, 0);
    }

    camera.position.add(shakeOffsetRef.current);
    camera.position.add(punchOffsetRef.current);
  });

  return (
    <PerspectiveCamera
      makeDefault
      position={[
        Math.sin(CAMERA_FIXED_YAW_RAD) *
          CAMERA_START_HEIGHT *
          CAMERA_ZOOM_Z_RATIO,
        CAMERA_START_HEIGHT,
        Math.cos(CAMERA_FIXED_YAW_RAD) *
          CAMERA_START_HEIGHT *
          CAMERA_ZOOM_Z_RATIO,
      ]}
      rotation={[
        CAMERA_FIXED_PITCH_RAD,
        CAMERA_FIXED_YAW_RAD,
        0,
      ]}
      fov={CAMERA_FOV}
    />
  );
};
