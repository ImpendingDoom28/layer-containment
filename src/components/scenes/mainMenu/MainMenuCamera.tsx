import { useFrame, useThree } from "@react-three/fiber";
import { FC, useEffect, useMemo, useRef } from "react";
import { PerspectiveCamera as ThreePerspectiveCamera, Vector3 } from "three";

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
import { getPlanetSphereCenter } from "../../../utils/planetSurfaceMapping";

const { durationSeconds } = MAIN_MENU_INTRO_CAMERA_CONFIG;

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
  const { camera, viewport } = useThree();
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
  // The orbit's anchor, captured when the flight lands: the azimuth of the
  // base at that moment, plus the orbit radius and height. The camera circles
  // the base's vertical axis at that radius and height, so the hand-off from
  // the flight is seamless and the circle never drifts as the planet turns.
  const orbitAnchorRef = useRef({ angle: 0, radius: 0, height: 0 });
  // The base's live world position (the board's centre, i.e. the planet's
  // north pole). The planet tilts during the intro (see `PlanetSpin`), which
  // swings the pole off the world axis, so the flight's look-at target and the
  // orbit's centre follow the base's actual position instead of a fixed point —
  // the flight heads straight for the base's orbit from the first frame instead
  // of descending to a fixed spot and correcting afterwards.
  const basePositionRef = useRef(new Vector3());
  // Scratch vectors for the per-frame base computation — allocations-free.
  const planetCentre = useMemo(() => new Vector3(), []);
  const baseUp = useMemo(() => new Vector3(0, 1, 0), []);

  // The base's world position: the board's centre is the planet's north pole,
  // mapped onto the sphere surface — one radius straight up from the sphere's
  // centre. Recomputed each frame so the flight tracks the tilted base.
  const updateBasePosition = () => {
    if (planetRadius <= 0) {
      basePositionRef.current.set(0, 0, 0);
      return;
    }
    planetCentre.copy(getPlanetSphereCenter(planetRadius));
    basePositionRef.current
      .copy(baseUp)
      .multiplyScalar(planetRadius)
      .add(planetCentre);
  };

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
    camera.position.set(
      startRadius,
      getMenuTitleHeight(planetRadius, viewport.aspect),
      0
    );
    camera.lookAt(0, 0, 0);
  }, [camera, planetRadius, viewport.aspect]);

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
    // Anchor the orbit at the angle the camera currently sits at: the circle
    // the camera follows from here on is fixed in the world (the same circle
    // regardless of the planet's rotation), so the anchor is captured once and
    // the per-frame orbit reads it instead of re-deriving it.
    const anchorAngle = Math.atan2(camera.position.z, camera.position.x);
    orbitAnchorRef.current = {
      angle: anchorAngle,
      radius,
      height,
    };
    angleRef.current = anchorAngle;
    camera.position.set(radius, height, 0);
    camera.lookAt(0, 0, 0);
  }, [introFinished, camera]);

  useFrame((_state, delta) => {
    const { radius, height, angleSpeed } = MAIN_MENU_CAMERA_CONFIG;

    // The base's live world position — the flight's look-at target and the
    // orbit's centre. Tracked every frame so the tilted planet's base stays
    // under the camera.
    updateBasePosition();
    const base = basePositionRef.current;

    // The flight has landed: orbit the base's vertical axis.
    if (introFinished) {
      // Ease the orbit's angular speed up from 0, so the hand-off from the
      // (stationary) flight end does not snap the camera into the drift.
      orbitSpeedRef.current = Math.min(
        orbitSpeedRef.current + delta * 0.02,
        angleSpeed
      );
      angleRef.current += delta * orbitSpeedRef.current;

      // The orbit rides the fixed world anchor: the same circle at the same
      // radius and height around the base's axis, whatever the planet does
      // underneath it.
      const anchor = orbitAnchorRef.current;
      camera.position.x =
        Math.cos(anchor.angle + angleRef.current) * anchor.radius;
      camera.position.z =
        Math.sin(anchor.angle + angleRef.current) * anchor.radius;
      camera.position.y = anchor.height;
      camera.lookAt(base.x, base.y, base.z);
      return;
    }

    const titleRadius = getMenuTitleRadius(planetRadius);
    const titleHeight = getMenuTitleHeight(planetRadius, viewport.aspect);

    // The title screen is still up: the camera holds its high title pose,
    // completely still — the stars and space stay static. The planet itself
    // turns beneath the logo instead (see `PlanetSpin` in MainMenuScene). No
    // flight yet.
    if (!introStarted) {
      camera.position.set(titleRadius, titleHeight, 0);
      camera.lookAt(0, 0, 0);
      return;
    }

    // The player dismissed the title screen: descend toward the base's orbit.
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

    // The view target follows the base's live position — the flight aims at
    // the base from the first frame (the planet's tilt is swinging it back to
    // the pole as the camera descends), so the camera heads straight for the
    // base's orbit instead of descending to a fixed spot and correcting
    // after the planet has settled.
    camera.lookAt(base.x, base.y, base.z);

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
