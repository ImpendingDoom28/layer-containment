import { useFrame, useThree } from "@react-three/fiber";
import { FC, useEffect, useRef } from "react";
import { PerspectiveCamera as ThreePerspectiveCamera } from "three";

import { useLevelStatics } from "../../../core/hooks/useLevelStatics";
import { useReducedMotion } from "../../../core/hooks/useReducedMotion";
import {
  introFinishedSelector,
  introStartedSelector,
  useMainMenuIntroStore,
} from "../../../core/stores/useMainMenuIntroStore";
import {
  MAIN_MENU_CAMERA_CONFIG,
  MAIN_MENU_INTRO_CAMERA_CONFIG,
  getMenuTitleHeight,
  getMenuTitleRadius,
} from "./constants";

const { durationSeconds } = MAIN_MENU_INTRO_CAMERA_CONFIG;

// Slow drift around the planet's pole while the title screen is up, so the
// surface turns beneath the logo (the planet reads as rotating).
const TITLE_ORBIT_SPEED = 0.03;

// The camera's far plane: the title pose floats ~600+ units above the planet
// (the whole sphere is framed), so the default far plane (1000) would clip the
// planet's far side. The R3F default camera is built with the fov this menu
// frames against, so only the far plane needs widening.
const CAMERA_FAR = 3000;

// Quintic smootherstep (6t⁵ − 15t⁴ + 10t³): zero slope AND zero curvature at
// both ends, so the flight neither starts nor lands with a jerk and the whole
// descent reads as one continuous glide instead of a piecewise ease-cruise-
// ease profile with visible speed bumps at the segment boundaries.
const smootherstep = (value: number): number => {
  const t = Math.min(Math.max(value, 0), 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
};

export const MainMenuCamera: FC = () => {
  const { camera } = useThree();
  const reducedMotion = useReducedMotion();
  // The planet's radius drives the title pose (the whole-sphere framing): the
  // board is 1/20 of the planet radius, so the pose scales with the level.
  const { radius: planetRadius } = useLevelStatics();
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
  // The orbit phase continues from wherever the flight left the camera, so
  // the hand-off to the orbit is seamless.
  const angleRef = useRef(0);
  // The orbit's angular speed ramps from 0 to its configured value after the
  // flight lands, so the camera eases into the drift instead of snapping
  // straight to the orbit speed.
  const orbitSpeedRef = useRef(0);

  // Widen the default camera's far plane so the title pose (far above the
  // planet) can frame the whole sphere. The fov stays the R3F default — the
  // title framing is computed against it (MENU_CAMERA_FOV).
  useEffect(() => {
    if (camera instanceof ThreePerspectiveCamera && camera.far < CAMERA_FAR) {
      camera.far = CAMERA_FAR;
      camera.updateProjectionMatrix();
    }
  }, [camera]);

  // The title-screen pose: high above the planet's north pole, looking
  // straight down at it, with the whole sphere framed. Also the reduced-motion
  // landing.
  useEffect(() => {
    const startRadius = getMenuTitleRadius(planetRadius);
    camera.position.set(startRadius, getMenuTitleHeight(planetRadius), 0);
    camera.lookAt(0, 0, 0);
  }, [camera, planetRadius]);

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
      // Ease the orbit's angular speed up from 0, so the hand-off from the
      // (stationary) flight end does not snap the camera into the drift.
      orbitSpeedRef.current = Math.min(
        orbitSpeedRef.current + delta * 0.02,
        angleSpeed
      );
      angleRef.current += delta * orbitSpeedRef.current;

      camera.position.x = Math.cos(angleRef.current) * radius;
      camera.position.z = Math.sin(angleRef.current) * radius;
      camera.position.y = height;
      camera.lookAt(0, 0, 0);
      return;
    }

    const titleRadius = getMenuTitleRadius(planetRadius);
    const titleHeight = getMenuTitleHeight(planetRadius);

    // The title screen is still up: the camera holds its high title pose but
    // drifts around the planet's pole, so the surface turns slowly beneath
    // the logo (the planet reads as rotating). No flight yet.
    if (!introStarted) {
      if (!reducedMotion) {
        angleRef.current += delta * TITLE_ORBIT_SPEED;
      }
      camera.position.x = Math.cos(angleRef.current) * titleRadius;
      camera.position.z = Math.sin(angleRef.current) * titleRadius;
      camera.position.y = titleHeight;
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
    const progress = smootherstep(raw);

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
      orbitSpeedRef.current = 0;
      useMainMenuIntroStore.getState().markIntroFinished();
    }
  });

  return null;
};
