import { useThree, useFrame } from "@react-three/fiber";
import { useQueryFirst } from "koota/react";
import { useEffect, useRef } from "react";
import {
  MathUtils,
  PerspectiveCamera as ThreePerspectiveCamera,
  Vector3,
} from "three";
import { PerspectiveCamera } from "@react-three/drei";
import {
  gridOffsetSelector,
  gridSizeSelector,
  useLevelStore,
} from "../../../core/stores/useLevelStore";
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
// The camera's on-screen pan axes in world space, rotated by the fixed yaw:
// `panRight` is world "screen right", `panUp` is world "screen up" (the
// direction the camera looks, projected onto the ground). Panning adds these
// so a held key / edge hover moves along the board's on-screen axes instead of
// drifting sideways once the rig is yawed.
const panRight = new Vector3();
const panUp = new Vector3();

/**
 * Live tuning of the fixed top-down rig. Every field defaults to the shipped
 * constants and the movement frame reads them every tick, so the values apply
 * while playing; the tuning panel (`HUDCameraTuner`) writes them and the
 * `__gameCamera` bridge exposes them. The constants themselves stay the source
 * of truth: the panel is the only writer, and once the tuned values are locked
 * into `cameraControls.ts` the panel is removed (it is temporarily mounted
 * unconditionally so the values can be tuned on the deployed version).
 */
// The tuning object's angle defaults derive from the same shipped constants the
// rig reads in production, so the panel's initial view always matches the
// shipped camera (and the constants stay the single source of truth). The
// round-trip is rounded to the nearest degree: the constants are defined as
// whole-degree angles, and the panel is a degree-based UI that shows these
// values directly.
const radToDeg = (rad: number): number => Math.round((rad * 180) / Math.PI);

export const cameraTuning = {
  pitchDeg: radToDeg(CAMERA_FIXED_PITCH_RAD),
  yawDeg: radToDeg(CAMERA_FIXED_YAW_RAD),
  fov: CAMERA_FOV,
  zoomMinHeight: CAMERA_ZOOM_MIN_HEIGHT,
  zoomMaxHeight: CAMERA_ZOOM_MAX_HEIGHT,
  startHeight: CAMERA_START_HEIGHT,
  /** Live readouts (written by the movement frame, read by the panel). */
  height: CAMERA_START_HEIGHT,
  panX: 0,
  panZ: 0,
};

/**
 * The camera's horizontal-offset ratio at the tuned pitch: the horizontal
 * component of the look direction is `cos(pitch)` and the vertical is
 * `sin(pitch)` (the yaw cancels in the ratio), so the camera's horizontal
 * offset tracks its height by `cos(|pitch|)/sin(|pitch|)`. At the shipped
 * pitch this equals `CAMERA_ZOOM_Z_RATIO`; it is recomputed from the live
 * pitch so tuning the pitch keeps the board centered in frame.
 */
const cameraZoomZRatio = (): number => {
  const pitchRad = Math.abs((cameraTuning.pitchDeg * Math.PI) / 180);
  if (pitchRad < 1e-6 || pitchRad > Math.PI / 2 - 1e-6) {
    return CAMERA_ZOOM_Z_RATIO;
  }
  return Math.cos(pitchRad) / Math.sin(pitchRad);
};

/** The pending micro punch: amplitude, remaining time, and kick direction. */
type PunchState = {
  amplitude: number;
  durationMs: number;
  remainingMs: number;
  /** Unit vector toward the event (the kick pulls the camera at it). */
  direction: Vector3;
};

const createIdlePunch = (): PunchState => ({
  amplitude: 0,
  durationMs: 0,
  remainingMs: 0,
  direction: new Vector3(),
});

type GameCameraProps = {
  movementSpeed?: number;
  shouldStopCamera: boolean;
  /** Eases the field of view into a tighter frame while paused. */
  paused: boolean;
};

export const GameCamera = ({
  movementSpeed = 10,
  shouldStopCamera,
  paused,
}: GameCameraProps) => {
  const gridSize = useLevelStore(gridSizeSelector);
  const tileSize = useGameStore(tileSizeSelector);
  const gridOffset = useLevelStore(gridOffsetSelector);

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
  // The micro punch (explosion / base damage) is one pending kick at a time:
  // a new event replaces whatever is still decaying, like the denied shake.
  const punchRef = useRef<PunchState>(createIdlePunch());
  const punchOffsetRef = useRef(new Vector3());
  // The resting fov is the camera's base fov; the pause effect tightens it by
  // `PAUSE_FOV_TIGHTEN` (see the fov frame below).
  const fovRef = useRef(cameraTuning.fov);
  const keybindings = useSettingsStore(keybindingsSelector);
  const reducedMotion = useReducedMotion();

  // The fixed top-down rig: the camera looks at a pan target on the board and
  // only ever pans that target (world XZ) and zooms its height, so its
  // orientation is set once and never touched again. The camera sits above and
  // behind the target along the fixed look direction (pitch + a 30° yaw), with
  // its horizontal offset split across X and Z by the yaw and scaled by the
  // height (`CAMERA_ZOOM_Z_RATIO`), so the board stays centered in frame at any
  // zoom. The zoom target is the single source of truth the frame eases toward;
  // both the wheel path and the touch-pinch path write it.
  const panTargetRef = useRef(new Vector3(0, 0, 0));
  const zoomTargetRef = useRef(cameraTuning.startHeight);
  const zoomHeightRef = useRef(cameraTuning.startHeight);

  // Edge pan: the pointer position (client px) the pan direction is derived
  // from. The frame reads it every tick, so the DOM handlers only track it.
  const pointerRef = useRef({ x: 0, y: 0 });
  // Whether the pointer currently rides the game field: false while it sits
  // over a camera-block HUD area or left the window, so neither an open menu
  // nor a cursor parked outside the viewport keeps panning the camera.
  const pointerActiveRef = useRef(false);

  // Touch pinch state: the two active pointers and the camera height at
  // pinch start, so the height can follow the finger-distance ratio.
  const pinchPointersRef = useRef<Map<number, { x: number; y: number }>>(
    new Map()
  );
  const pinchStartDistanceRef = useRef(0);
  const pinchStartHeightRef = useRef(cameraTuning.startHeight);
  const isPinchingRef = useRef(false);
  // Whether the in-flight pinch last had a finger over a camera-block area.
  // When it returns to the board the pinch reference is rebased to the current
  // distance/height, so movement made while blocked is not applied on resume.
  const pinchWasBlockedRef = useRef(false);

  // The HUD denial shake is driven by `HudAnimationSystem` (DOM side); the
  // camera only adds its own shake.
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

  // Micro punches for big events: a tiny kick when an AoE / rocket
  // explosion lands, a slightly stronger one when the base takes damage.
  // Both reuse the denied-shake decay in useFrame (a linear fade of a single
  // directional kick) at a much smaller amplitude. Skipped under
  // `prefers-reduced-motion`, like the denial shake.
  const baseHealth = useBaseHealth();
  const base = useQueryFirst(isBase);
  // The base-damage baseline is tracked per base *entity*, not per health
  // value: a restart removes the old base (health reads 0) before the new one
  // spawns, and the drop from the old base's health to 0 is not a hit.
  const lastBaseIdRef = useRef<number | undefined>(undefined);
  const lastBaseHealthRef = useRef(0);
  const baseId = base?.id();

  // Flat-field (x, z) mapped onto the planet surface: the kick aims at where
  // the blast actually is. No position (base damage) falls back to the field
  // center, which on a spherical field is straight up.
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
    punch.amplitude = amplitude;
    punch.durationMs = durationMs;
    punch.remainingMs = durationMs;
    if (len < 1e-6) {
      punch.direction.set(0, 0, 0);
    } else {
      punch.direction.set(dx / len, dy / len, dz / len);
    }
  };

  // The explosion and comet-impact punches are view-driven signals (the
  // detonation FX and the comet reveal), not world state, so they stay on the
  // event bus. The base-damage punch is world state (the base's health
  // drops), so it is driven from the world below instead of
  // `BASE_DAMAGE_TAKEN`.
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
    // `startPunch` / `flatToWorld` close over exactly `camera`, `gridSize` and
    // `tileSize`, so they are stable across those deps; re-subscribing on them
    // keeps the listeners fresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, gridSize, tileSize]);

  // The base-damage punch: the base's health is world state (the `isBase`
  // entity's `HealthInfo`), so it is detected from the world the same way
  // `HUDBaseDamageFlash` detects it — a drop in the reactive `baseHealth`
  // read — instead of the `BASE_DAMAGE_TAKEN` event. The baseline is tracked
  // per base entity (its id): re-baseline without a punch when the base
  // disappears (a restart removes the old base before the new one spawns, and
  // that drop to 0 is not a hit) or changes, and punch only when the same
  // base's health decreases.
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

  // On-screen D-pad (mobile control scheme): the pad holds/releases camera
  // moves through the event emitter, the same source of truth as physical
  // keys. Only wired while the mobile scheme is active so keyboard players
  // don't pay for a dead listener.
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
      // The pad (or the scheme) can hide while a D-pad button is still held,
      // so clear the flags it set instead of letting a stale move drive the
      // camera.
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

  // Zoom: every wheel event zooms — a plain mouse wheel, a trackpad's
  // two-finger scroll, and (on macOS) a trackpad pinch, which arrives as a
  // wheel event with `ctrlKey` set. The deltas land on the zoom target and
  // the frame eases the height toward it. Wheeling over a camera-block area
  // (an open menu, the settings panel) leaves the page scroll untouched, and
  // the camera keeps its zoom while a modal is up only while it is unlocked.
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

      // The zoom axis is the camera's height above the board, so a lower height
      // is closer in (zoomed in). Scrolling up (negative deltaY) zooms in, so
      // the raw delta (negative up) lowers the target — no negation. The macOS
      // trackpad pinch arrives here as a ctrlKey wheel event and shares this
      // expression, so it zooms the same way.
      let units = 0;
      if (e.deltaMode === WheelEvent.DOM_DELTA_LINE) {
        units = e.deltaY * lineUnits;
      } else if (e.deltaMode === WheelEvent.DOM_DELTA_PAGE) {
        units = e.deltaY * pageUnits;
      } else {
        units = e.deltaY * pixelFactor;
      }

      zoomTargetRef.current = Math.max(
        cameraTuning.zoomMinHeight,
        Math.min(
          cameraTuning.zoomMaxHeight,
          zoomTargetRef.current + units
        )
      );
    };

    window.addEventListener("wheel", handleWheel, { passive: false });
    return () => window.removeEventListener("wheel", handleWheel);
  }, [shouldStopCamera]);

  // Touch pinch zoom: two pointers on the canvas drive the camera height by
  // their distance ratio. Single pointers stay free for tower placement, and
  // the pinch only engages once a second finger lands, so a placement tap is
  // never swallowed. Pointer capture keeps the track alive when a finger
  // slips off the canvas.
  useEffect(() => {
    const canvas = gl.domElement;

    const pointers = pinchPointersRef.current;

    const handlePointerDown = (e: PointerEvent) => {
      if (e.pointerType !== "touch" || shouldStopCamera) {
        return;
      }
      // A fresh touch gesture begins here; clear any pinch-release suppression
      // left over from a pinch whose release click never reached the board, so
      // the next deliberate tap places instead of being swallowed.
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
      // A captured pinch keeps tracking even when a finger slips onto a HUD
      // camera-block area (an open menu, the tower shop). Skip the zoom write
      // while either tracked touch rides such an area, but keep the pointers
      // tracked and the release suppression armed so an unblocked pinch still
      // works and its release cannot place a tower.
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
      // Resume after a blocked period: rebase the pinch reference to the current
      // distance and height so the movement made while a finger rode a
      // camera-block area is not applied when the pinch becomes unblocked.
      if (pinchWasBlockedRef.current) {
        pinchStartDistanceRef.current = distance;
        pinchStartHeightRef.current = zoomTargetRef.current;
        pinchWasBlockedRef.current = false;
        return;
      }
      const ratio = distance / pinchStartDistanceRef.current;
      // The zoom axis is the camera's height above the board, so a lower height
      // is closer in (zoomed in). Pinching out (fingers apart, ratio > 1) zooms
      // in, so the height divides by the scale.
      const scale = Math.pow(ratio, CAMERA_ZOOM_TOUCH_STRENGTH);
      zoomTargetRef.current = Math.max(
        cameraTuning.zoomMinHeight,
        Math.min(
          cameraTuning.zoomMaxHeight,
          pinchStartHeightRef.current / scale
        )
      );
    };

    const handlePointerEnd = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) {
        if (isPinchingRef.current) {
          if (e.type === "pointercancel") {
            // A cancelled gesture is interrupted by the browser (a swipe, a
            // system gesture): no release click will reach the board, so there
            // is nothing to suppress. Clear any pending suppression instead of
            // arming it, so a later click is never swallowed.
            resetBoardClickSuppression();
          } else {
            // A pinch that just ended must not let its pointerup land as a
            // placement click on the board below.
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

  // Edge pan: track the pointer so the frame can derive the pan direction
  // from where the cursor rides the screen borders (including the corners).
  // Touch pointers are ignored — the D-pad covers panning on mobile. A
  // pointer over a camera-block area (an open menu) or one that left the
  // window deactivates the pan instead of leaving a stale edge position.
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
    camera.rotation.set(
      (cameraTuning.pitchDeg * Math.PI) / 180,
      (cameraTuning.yawDeg * Math.PI) / 180,
      0
    );
    // Seat the camera above and behind the board center along the fixed look
    // direction (pitch + yaw), so the board is centered in frame on level load.
    // The camera looks along `(-sinYaw·cosPitch, sinPitch, -cosYaw·cosPitch)`,
    // so it sits along the reverse: the horizontal offset is
    // `height * CAMERA_ZOOM_Z_RATIO`, split across X (`+sinYaw`) and Z
    // (`+cosYaw`) by the yaw.
    panTargetRef.current.set(0, 0, 0);
    const horizontalOffset =
      cameraTuning.startHeight * cameraZoomZRatio();
    camera.position.set(
      Math.sin((cameraTuning.yawDeg * Math.PI) / 180) * horizontalOffset,
      cameraTuning.startHeight,
      Math.cos((cameraTuning.yawDeg * Math.PI) / 180) * horizontalOffset
    );

    initialized.current = true;
  }, [camera]);

  // Dev-only seam: exposes the live camera (and the zoom target) on window so
  // the rig's behavior can be asserted numerically from a Playwright script or
  // the browser console. Stripped from production builds (`import.meta.env.DEV`).
  useEffect(() => {
    if (!import.meta.env.DEV) {
      return;
    }
    const bridge = {
      camera,
      getZoomTarget: () => zoomTargetRef.current,
      getPointer: () => ({ ...pointerRef.current }),
      isPointerActive: () => pointerActiveRef.current,
      tuning: cameraTuning,
    };
    (window as unknown as { __gameCamera?: typeof bridge }).__gameCamera =
      bridge;
    return () => {
      delete (window as unknown as { __gameCamera?: unknown }).__gameCamera;
    };
  }, [camera]);

  // Ease the field of view into a tighter frame while paused (and back on
  // resume). The pause target is the camera's base fov tightened by
  // `PAUSE_FOV_TIGHTEN`, so it stays consistent with whatever the base fov is.
  // Kept separate from the movement frame below so the zoom works even when the
  // camera is locked. Under reduced motion the fov snaps to its target instead
  // of animating.
  useFrame((_, delta) => {
    const target = paused
      ? cameraTuning.fov - PAUSE_FOV_TIGHTEN
      : cameraTuning.fov;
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

    // Pan: WASD / arrow keys / the touch D-pad move along the board's on-screen
    // axes. The rig is yawed, so "screen right/up" are not world +X/-Z — the
    // input is expressed in screen space and rotated into world XZ by the fixed
    // yaw (`panRight` / `panUp`), so a held key moves along the board instead of
    // drifting sideways. Edge panning adds a second contribution while the
    // pointer rides a screen border, ramping from 0 at the zone's inner edge to
    // full speed at the border itself; the horizontal component is scaled up so
    // a left/right (or corner) sweep is faster.
    const { forward, backward, left, right } = moveState.current;

    // The camera's on-screen axes in world space, from the fixed yaw.
    const yawRad = (cameraTuning.yawDeg * Math.PI) / 180;
    const sinYaw = Math.sin(yawRad);
    const cosYaw = Math.cos(yawRad);
    // The rig's orientation is fixed in production, but the dev tuning panel
    // can change it while playing, so re-apply the (YXZ) rotation every frame:
    // it is a no-op when the values are unchanged, and it keeps the live pitch
    // / yaw sliders effective without a remount.
    camera.rotation.set(
      (cameraTuning.pitchDeg * Math.PI) / 180,
      yawRad,
      0
    );
    // With the YXZ rig (yaw about Y, then pitch about X), the ground-projected
    // screen axes are: right = (cosYaw, 0, -sinYaw); up = the look direction
    // projected onto the ground = (-sinYaw, 0, -cosYaw).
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

    // A full-screen camera block (an open upgrade panel, a menu) can mount while
    // the pointer sits still, so the cached `pointerActiveRef` can be stale. When
    // the pointer rides a border — the only place edge panning engages — recheck
    // the live block state so panning stops behind the overlay instead of waiting
    // for the next pointermove. The recheck is skipped outside the border zones,
    // so the per-frame `elementFromPoint` is only paid while panning could occur.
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

    // The edge ramp is in screen space (x = right, z = down, so a pointer at the
    // top border has z < 0). Scale the horizontal component up so a left/right
    // (or corner) sweep is faster, then rotate into world XZ by the fixed yaw —
    // the same basis the keyboard input uses. The diagonal cap below still
    // applies, so a boosted corner keeps its direction but moves faster across.
    const boostedEdgeRampX = edgeRampX * CAMERA_EDGE_PAN_HORIZONTAL_SPEED;
    edgePanVector.set(0, 0, 0);
    edgePanVector.addScaledVector(panRight, boostedEdgeRampX);
    edgePanVector.addScaledVector(panUp, -edgeRampZ);
    if (edgePanVector.lengthSq() > 1) {
      edgePanVector.normalize();
    }
    moveVector.add(edgePanVector);

    // Clamp (not normalize) so the edge ramp's sub-unit magnitude survives: a
    // pointer 10px into the 40px border zone pans at a quarter speed, while a
    // keyboard diagonal or a held key plus an edge hover still caps at full
    // speed. Normalizing here would flatten every partial edge input to full.
    if (moveVector.lengthSq() > 1) {
      moveVector.normalize();
    }
    if (moveVector.lengthSq() > 0) {
      moveVector.multiplyScalar(movementSpeed * delta);
      panTargetRef.current.add(moveVector);
    }

    // Zoom: the height eases toward the wheel/pinch target (an exponential
    // damp — fast at first, settling as it approaches). Under reduced motion
    // it snaps, like the pause fov.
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

    // Clamp the pan target to the field bounds (a little past the board edge so
    // the player can peek at the rim), then seat the camera above and behind it
    // along the fixed look direction.
    const fieldSize = gridSize * tileSize;
    const fieldMinX = gridOffset - 10;
    const fieldMaxX = gridOffset + fieldSize + 10;
    const fieldMinZ = gridOffset - 10;
    const fieldMaxZ = gridOffset + fieldSize + 10;

    panTargetRef.current.x = Math.max(
      fieldMinX,
      Math.min(fieldMaxX, panTargetRef.current.x)
    );
    panTargetRef.current.z = Math.max(
      fieldMinZ,
      Math.min(fieldMaxZ, panTargetRef.current.z)
    );

    // Seat the camera above and behind the pan target along the fixed look
    // direction (pitch + yaw): the camera looks along
    // `(-sinYaw·cosPitch, sinPitch, -cosYaw·cosPitch)`, so it sits along the
    // reverse — the horizontal offset is `height * CAMERA_ZOOM_Z_RATIO`, split
    // across X (`+sinYaw`) and Z (`+cosYaw`) by the yaw.
    const horizontalOffset = nextHeight * cameraZoomZRatio();
    camera.position.set(
      panTargetRef.current.x +
        Math.sin(yawRad) * horizontalOffset,
      nextHeight,
      panTargetRef.current.z +
        Math.cos(yawRad) * horizontalOffset
    );

    // Dev-only readout for the tuning panel: the live height and pan target,
    // so the panel can show what the rig is actually doing.
    cameraTuning.height = nextHeight;
    cameraTuning.panX = panTargetRef.current.x;
    cameraTuning.panZ = panTargetRef.current.z;

    const decMs = delta * MS_PER_SECOND;

    const shakeMs = shakeRemainingMsRef.current;
    if (shakeMs > 0) {
      shakeRemainingMsRef.current = Math.max(0, shakeMs - decMs);
      const fade = shakeMs / UI_ACTION_DENIED_CAMERA_SHAKE_DURATION_MS;
      const amp = UI_ACTION_DENIED_CAMERA_SHAKE_AMPLITUDE * fade;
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

    // The micro punch (explosion / base damage): the same decaying offset as
    // the denied shake, but a single directional kick toward the event
    // instead of a jitter. The camera is pulled toward the blast on the way
    // in and springs back over the remaining window, so the punch reads as a
    // hit, not a drift.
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
        Math.sin((cameraTuning.yawDeg * Math.PI) / 180) *
          cameraTuning.startHeight *
          cameraZoomZRatio(),
        cameraTuning.startHeight,
        Math.cos((cameraTuning.yawDeg * Math.PI) / 180) *
          cameraTuning.startHeight *
          cameraZoomZRatio(),
      ]}
      rotation={[
        (cameraTuning.pitchDeg * Math.PI) / 180,
        (cameraTuning.yawDeg * Math.PI) / 180,
        0,
      ]}
      fov={cameraTuning.fov}
    />
  );
};
