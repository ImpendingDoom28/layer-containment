import { useFrame, useThree } from "@react-three/fiber";
import { FC, useEffect, useRef } from "react";

import { useReducedMotion } from "../../../core/hooks/useReducedMotion";
import {
  introFinishedSelector,
  introStartedSelector,
  useMainMenuIntroStore,
} from "../../../core/stores/useMainMenuIntroStore";
import {
  MAIN_MENU_CAMERA_CONFIG,
  MAIN_MENU_INTRO_CAMERA_CONFIG,
} from "./constants";

const {
  startHeight,
  startRadius,
  durationSeconds,
  easeStart,
  easeEnd,
} = MAIN_MENU_INTRO_CAMERA_CONFIG;

// Slow drift around the planet's pole while the title screen is up, so the
// surface turns beneath the logo (the planet reads as rotating).
const TITLE_ORBIT_SPEED = 0.03;

// Smoothstep-style ease with zero slope at both ends (3t² - 2t³). Used for the
// flight's ease-in and ease-out segments.
const easeSmooth = (value: number): number =>
  value * value * (3 - 2 * value);

// Piecewise progress: ease in over the first `easeStart`, cruise through the
// middle at full speed, ease out over the last `easeEnd`. The three segments
// are joined with matching slopes (all zero at the ease ends, all 1 in the
// cruise) so the camera neither starts nor lands at a jarring velocity, and
// there are no abrupt speed changes at the segment boundaries.
const flightProgress = (raw: number): number => {
  const easedSpan = 1 - easeStart - easeEnd;
  if (raw <= easeStart) {
    return easeStart * easeSmooth(raw / easeStart);
  }
  if (raw <= easeStart + easedSpan) {
    return easeStart + (raw - easeStart);
  }
  const tail = (raw - easeStart - easedSpan) / easeEnd;
  return easeStart + easedSpan + easeEnd * (1 - easeSmooth(1 - tail));
};

export const MainMenuCamera: FC = () => {
  const { camera } = useThree();
  const reducedMotion = useReducedMotion();
  const introStarted = useMainMenuIntroStore(introStartedSelector);
  const introFinished = useMainMenuIntroStore(introFinishedSelector);
  // The flight runs on wall-clock time, not the accumulated frame delta: a
  // slow first frame (shader compile, a busy tab) must not swallow the whole
  // flight in one step.
  const flightStartRef = useRef<number | null>(null);
  // The camera pose captured when the flight begins (the title drift leaves
  // it at an arbitrary angle), so the descent spirals from there instead of
  // snapping.
  const flightStartPoseRef = useRef<{
    angle: number;
    radius: number;
    height: number;
  } | null>(null);
  const timeRef = useRef(0);
  // The orbit phase continues from wherever the flight left the camera, so
  // the hand-off to the orbit is seamless.
  const angleRef = useRef(0);

  // The title-screen pose: high above the planet's north pole, looking
  // straight down at it. Also the reduced-motion landing.
  useEffect(() => {
    camera.position.set(startRadius, startHeight, 0);
    camera.lookAt(0, 0, 0);
  }, [camera]);

  // Reduced motion skips the whole title sequence: no drift, no flight. As
  // soon as the game is ready, snap the camera to the orbit pose and finish
  // the intro without waiting for input, so the menu appears on its own.
  useEffect(() => {
    // Once the intro has finished (or reduced motion turns on mid-orbit), the
    // camera already sits on the orbit rig — re-snapping it would jump the
    // orbit angle back to 0.
    if (!reducedMotion || introFinished) return;
    const { radius, height } = MAIN_MENU_CAMERA_CONFIG;
    angleRef.current = 0;
    camera.position.set(radius, height, 0);
    camera.lookAt(0, 0, 0);
    useMainMenuIntroStore.getState().startIntroFlight();
    useMainMenuIntroStore.getState().markIntroFinished();
  }, [reducedMotion, introFinished, camera]);

  // Reset the flight clock whenever the player dismisses the title screen.
  useEffect(() => {
    if (introStarted) {
      flightStartRef.current = null;
      flightStartPoseRef.current = null;
    }
  }, [introStarted]);

  useEffect(() => {
    if (!introFinished) return;
    const { radius, height } = MAIN_MENU_CAMERA_CONFIG;
    // Resume the orbit at the angle the camera currently sits at.
    angleRef.current = Math.atan2(camera.position.z, camera.position.x);
    camera.position.set(radius, height, 0);
    camera.lookAt(0, 0, 0);
  }, [introFinished, camera]);

  useFrame((_state, delta) => {
    const { radius, height, angleSpeed } = MAIN_MENU_CAMERA_CONFIG;

    // The flight has landed: orbit the menu rig.
    if (introFinished) {
      timeRef.current += delta;
      angleRef.current += delta * angleSpeed;

      camera.position.x = Math.cos(angleRef.current) * radius;
      camera.position.z = Math.sin(angleRef.current) * radius;
      camera.position.y = height;
      camera.lookAt(0, 0, 0);
      return;
    }

    // The title screen is still up: the camera holds its high title pose but
    // drifts around the planet's pole, so the surface turns slowly beneath
    // the logo (the planet reads as rotating). No flight yet.
    if (!introStarted) {
      if (!reducedMotion) {
        timeRef.current += delta;
        angleRef.current += delta * TITLE_ORBIT_SPEED;
      }
      camera.position.x = Math.cos(angleRef.current) * startRadius;
      camera.position.z = Math.sin(angleRef.current) * startRadius;
      camera.position.y = startHeight;
      camera.lookAt(0, 0, 0);
      return;
    }

    // The player dismissed the title screen: descend toward the orbit pose.
    if (flightStartRef.current === null) {
      flightStartRef.current = performance.now();
      flightStartPoseRef.current = {
        angle: Math.atan2(camera.position.z, camera.position.x),
        radius: Math.hypot(camera.position.x, camera.position.z),
        height: camera.position.y,
      };
    }
    const elapsedSeconds =
      (performance.now() - flightStartRef.current) / 1000;
    const raw = Math.min(elapsedSeconds / durationSeconds, 1);
    const progress = flightProgress(raw);

    const startPose = flightStartPoseRef.current;
    if (startPose) {
      // Spiral down: the angle eases back to 0 (the orbit's start), the
      // radius and height ease into the orbit pose.
      const angle = startPose.angle * (1 - progress);
      const flightRadius =
        startPose.radius + (radius - startPose.radius) * progress;
      const flightHeight =
        startPose.height + (height - startPose.height) * progress;
      camera.position.x = Math.cos(angle) * flightRadius;
      camera.position.z = Math.sin(angle) * flightRadius;
      camera.position.y = flightHeight;
    }

    // The view target stays on the planet's centre (the board's centre) —
    // only the camera's own height and radius ease into the orbit pose.
    camera.lookAt(0, 0, 0);

    // Park the orbit phase exactly where the flight ends, so the hand-off
    // does not snap the camera around.
    if (raw >= 1) {
      angleRef.current = 0;
      useMainMenuIntroStore.getState().markIntroFinished();
    }
  });

  return null;
};
