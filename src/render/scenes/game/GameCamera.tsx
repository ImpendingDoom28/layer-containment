import { useFrame } from "@react-three/fiber";
import { useQueryFirst } from "koota/react";
import { useCallback, useEffect, useMemo, useRef } from "react";
import {
  MathUtils,
  PerspectiveCamera as ThreePerspectiveCamera,
  Vector3,
} from "three";
import type { Camera, Object3D } from "three";
import { PerspectiveCamera } from "@react-three/drei";
import { useLevelStatics } from "../../../app/hooks/useLevelStatics";
import {
  tileSizeSelector,
  useGameStore,
} from "../../../app/stores/useGameStore";
import { gameEvents } from "../../../shared/eventEmitter";
import type { CameraMove } from "../../../app/keybindingsConstants";
import { isBase } from "../../../game/ecs/traits/base";
import { GameEvent } from "../../../game/types/enums/events";
import type { UiActionDeniedData } from "../../../game/types/game";
import {
  MS_PER_SECOND,
  UI_ACTION_DENIED_CAMERA_SHAKE_AMPLITUDE,
  UI_ACTION_DENIED_CAMERA_SHAKE_DURATION_MS,
  UI_ACTION_DENIED_CAMERA_SHAKE_FREQ_X,
  UI_ACTION_DENIED_CAMERA_SHAKE_FREQ_Y,
  UI_ACTION_DENIED_CAMERA_SHAKE_FREQ_Z,
  UI_ACTION_DENIED_CAMERA_SHAKE_SCALE_XZ,
  UI_ACTION_DENIED_CAMERA_SHAKE_SCALE_Y,
} from "../../../ui/constants/uiActionDeniedFeedback";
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
  COMET_APPROACH_SHAKE_AMPLITUDE,
  COMET_IMPACT_SHAKE_AMPLITUDE,
  COMET_IMPACT_SHAKE_DURATION_MS,
} from "../../constants/cameraPunch";
import {
  PAUSE_FOV_TIGHTEN,
  PAUSE_FOV_DAMP_LAMBDA,
} from "../../constants/pauseVisuals";
import {
  CAMERA_FIXED_PITCH_RAD,
  CAMERA_FIXED_YAW_RAD,
  CAMERA_FOV,
  CAMERA_START_HEIGHT,
  CAMERA_ZOOM_Z_RATIO,
} from "../../constants/cameraControls";
import { useReducedMotion } from "../../../app/hooks/useReducedMotion";
import { sampleCometApproach } from "./cometCameraShake";
import { openingView } from "./openingView";
import { useFixedRigCamera } from "../shared/useFixedRigCamera";
import { useBaseHealth } from "../../../app/hooks/useBaseHealth";
import {
  flatCombatPointToWorldPosition,
  getPlanetRadius,
} from "../../../game/level/planetSurfaceMapping";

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
  descendingComets?: ReadonlyMap<Object3D, number>;
};

export const GameCamera = ({
  movementSpeed = 10,
  shouldStopCamera,
  paused,
  descendingComets,
}: GameCameraProps) => {
  const { gridSize, gridOffset, pathWaypoints } = useLevelStatics();
  const initialView = useCallback(
    (aspect: number) => openingView(pathWaypoints, aspect),
    [pathWaypoints]
  );
  const tileSize = useGameStore(tileSizeSelector);

  // The fixed top-down rig (pan/zoom/edge-pan input and the frame that seats
  // the camera) lives in the shared hook; this component adds the game's own
  // feedback on top: the denial shake, the event punches, and the pause fov.
  const { camera, handle, bridge, getTargetDistance } = useFixedRigCamera({
    movementSpeed,
    shouldStopCamera,
    fieldSize: gridSize * tileSize,
    fieldOffset: gridOffset,
    initialView,
  });
  const shakeOffsetRef = useRef(new Vector3());
  const shakeRemainingMsRef = useRef(0);
  // One pending punch at a time: a new event replaces the decaying one.
  const punchRef = useRef<PunchState>(createIdlePunch());
  const punchOffsetRef = useRef(new Vector3());
  const cometImpactMsRef = useRef(0);
  const cometShakeOffset = useMemo(() => new Vector3(), []);
  const fovRef = useRef(CAMERA_FOV);
  const reducedMotion = useReducedMotion();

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
    const distance = getTargetDistance();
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
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        cometImpactMsRef.current = COMET_IMPACT_SHAKE_DURATION_MS;
      }
      startPunch(
        CAMERA_PUNCH_COMET_IMPACT_AMPLITUDE,
        CAMERA_PUNCH_COMET_IMPACT_DURATION_MS,
        flatToWorld(data)
      );
    };

    const onLevelEntered = () => {
      cometImpactMsRef.current = 0;
    };
    const unsubscribeLevelEntered = gameEvents.on(
      GameEvent.LEVEL_ENTERED,
      onLevelEntered
    );
    const punchOffset = punchOffsetRef.current;
    const unsubscribeExplosion = gameEvents.on(
      GameEvent.PROJECTILE_EXPLOSION,
      onExplosion
    );
    const unsubscribeCometImpact = gameEvents.on(
      GameEvent.COMET_IMPACT,
      onCometImpact
    );
    return () => {
      unsubscribeLevelEntered();
      unsubscribeExplosion();
      unsubscribeCometImpact();
      punchRef.current = createIdlePunch();
      cometImpactMsRef.current = 0;
      camera.position.sub(punchOffset);
      punchOffset.set(0, 0, 0);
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
      handle.setMove(data.move, data.down);
    };

    const unsubscribe = gameEvents.on(
      GameEvent.TOUCH_CAMERA_MOVE,
      handleTouchMove
    );
    return () => {
      unsubscribe();
      // Clear flags in case the pad hides while a button is still held.
      handle.clearMoves();
    };
  }, [shouldStopCamera, handle]);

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

  // Feedback frame: runs after the rig's frame, which re-seats the camera to
  // the pan/zoom base every frame — so the previous shake/punch offsets are
  // already gone and this frame just layers the current ones on top (no
  // subtraction: subtracting them would double-count against the re-seat).
  useFrame((state, delta) => {
    if (shouldStopCamera) {
      return;
    }

    const decMs = delta * MS_PER_SECOND;

    const shakeMs = shakeRemainingMsRef.current;
    if (shakeMs > 0) {
      shakeRemainingMsRef.current = Math.max(0, shakeMs - decMs);
      const fade = shakeMs / UI_ACTION_DENIED_CAMERA_SHAKE_DURATION_MS;
      const distance = getTargetDistance();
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

    const impactMs = Math.max(0, cometImpactMsRef.current - decMs);
    cometImpactMsRef.current = impactMs;
    if (!paused && !reducedMotion && (descendingComets?.size || impactMs > 0)) {
      const distance = getTargetDistance();
      const approach = descendingComets?.size
        ? sampleCometApproach(
            descendingComets,
            camera,
            distance,
            cometShakeOffset
          )
        : 0;
      const impact = impactMs / COMET_IMPACT_SHAKE_DURATION_MS;
      const strength = Math.max(
        approach * COMET_APPROACH_SHAKE_AMPLITUDE,
        impact ** 2 * COMET_IMPACT_SHAKE_AMPLITUDE
      );
      if (strength > 0) {
        const amplitude = strength * punchScale(camera, distance);
        const time = state.clock.elapsedTime;
        cometShakeOffset
          .set(
            Math.sin(time * 57) * amplitude,
            Math.cos(time * 71) * amplitude * 0.65,
            0
          )
          .applyQuaternion(camera.quaternion);
        camera.position.add(cometShakeOffset);
      }
    }

    camera.position.add(shakeOffsetRef.current);
    camera.position.add(punchOffsetRef.current);
  });

  // Dev-only seam: exposes the camera on window for Playwright/console
  // assertions; stripped from production builds.
  useEffect(() => {
    if (!import.meta.env.DEV) {
      return;
    }
    (window as unknown as { __gameCamera?: typeof bridge }).__gameCamera =
      bridge;
    return () => {
      delete (window as unknown as { __gameCamera?: unknown }).__gameCamera;
    };
  }, [bridge]);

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
