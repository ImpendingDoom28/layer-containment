import { useFrame, useThree } from "@react-three/fiber";
import { FC, useCallback, useEffect, useMemo, useRef } from "react";
import {
  PerspectiveCamera as ThreePerspectiveCamera,
  Quaternion,
  Vector3,
} from "three";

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
import { planetSpinRotation } from "./planetSpinRotation";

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
  // The camera pose captured when the flight begins, so the descent glides
  // from where the title screen left it instead of snapping.
  const flightStartPoseRef = useRef<Vector3 | null>(null);
  // The orbit phase continues from wherever the flight left the camera, so
  // the hand-off to the orbit is seamless.
  const angleRef = useRef(0);
  // The orbit's frame is frozen at the flight's landing pose: the camera
  // circles a fixed centre with a fixed up and basis, at a constant angular
  // speed — it does NOT follow the planet's turn (the planet rotates beneath
  // it). Set once when the flight lands.
  const orbitBaseRef = useRef(new Vector3());
  const orbitUpRef = useRef(new Vector3(0, 1, 0));
  const orbitRightRef = useRef(new Vector3());
  const orbitForwardRef = useRef(new Vector3());
  // The board's live world position: the planet's north pole under the
  // planet's live orientation (tilt + spin, published by `PlanetSpin` every
  // frame). The board rides the planet's turn — it is NOT a fixed point — so
  // the flight tracks it and the orbit circles it.
  const basePositionRef = useRef(new Vector3());
  // The planet's live up (the board's surface normal) under the same
  // orientation: the orbit's vertical.
  const upRef = useRef(new Vector3(0, 1, 0));
  // Scratch vectors for the per-frame tracking — allocations-free.
  const planetCentre = useMemo(() => new Vector3(), []);
  const up = useMemo(() => new Vector3(0, 1, 0), []);
  const right = useMemo(() => new Vector3(), []);
  const forward = useMemo(() => new Vector3(), []);
  const helper = useMemo(() => new Vector3(), []);
  // The flight's end pose (the orbit's start), recomputed every frame: the
  // board keeps turning during the flight, so the end pose moves with it.
  const flightEndPoseRef = useRef(new Vector3());
  // The flight's view rotation: the title pose's orientation, slerped to the
  // landing orientation (look at the board's live position with the camera's
  // up on the planet's live up) — the view rotates slowly and continuously
  // instead of snapping at the flight's start.
  const flightStartQuaternionRef = useRef<Quaternion | null>(null);
  const flightEndQuaternionRef = useRef(new Quaternion());
  // Scratch quaternion for the per-frame orientation blend.
  const orientationScratch = useMemo(() => new Quaternion(), []);

  // The board's pose at phase `theta`: the base plus the planet's up times
  // the orbit height, plus the horizontal circle around the base.
  const orbitPosition = useCallback(
    (theta: number, out: Vector3): Vector3 => {
      const { radius, height } = MAIN_MENU_CAMERA_CONFIG;
      const base = basePositionRef.current;
      out
        .copy(base)
        .addScaledVector(upRef.current, height)
        .addScaledVector(right, Math.cos(theta) * radius)
        .addScaledVector(forward, Math.sin(theta) * radius);
      return out;
    },
    [right, forward]
  );

  // Freeze the orbit's frame at the camera's current pose: the centre, the
  // up, and the horizontal basis the camera circles with. Called once when
  // the flight lands — the orbit then runs on this frozen frame alone, at a
  // constant speed, independent of the planet's turn.
  const freezeOrbitFrame = useCallback(() => {
    const { height } = MAIN_MENU_CAMERA_CONFIG;
    orbitBaseRef.current.copy(camera.position);
    // The centre sits one orbit height below the camera, along the current
    // up (the planet's live surface normal at the landing).
    orbitBaseRef.current.addScaledVector(upRef.current, -height);
    orbitUpRef.current.copy(upRef.current);
    // The horizontal basis: any vector not parallel to the up, crossed with
    // it, then crossed back — the same construction as the live tracking.
    helper.set(1, 0, 0);
    if (Math.abs(orbitUpRef.current.dot(helper)) > 0.9) {
      helper.set(0, 0, 1);
    }
    orbitRightRef.current.crossVectors(orbitUpRef.current, helper).normalize();
    orbitForwardRef.current
      .crossVectors(orbitUpRef.current, orbitRightRef.current)
      .normalize();
  }, [camera, upRef, helper]);

  // The frozen orbit's pose at phase `theta`: the frozen centre plus the
  // frozen up times the orbit height, plus the circle around it.
  const frozenOrbitPosition = useCallback(
    (theta: number, out: Vector3): Vector3 => {
      const { radius, height } = MAIN_MENU_CAMERA_CONFIG;
      out
        .copy(orbitBaseRef.current)
        .addScaledVector(orbitUpRef.current, height)
        .addScaledVector(orbitRightRef.current, Math.cos(theta) * radius)
        .addScaledVector(orbitForwardRef.current, Math.sin(theta) * radius);
      return out;
    },
    []
  );

  // Track the board's live position and orientation: the planet's north pole
  // under the published spin rotation, and the orbit's horizontal basis (any
  // vector not parallel to the pole, crossed with it, then crossed back).
  // `right` is the orbit's phase reference direction: the tilt tips the pole
  // toward the title camera (+X), so anchoring the orbit's phase to it keeps
  // the landed camera on the side the flight came from instead of swinging it
  // around the board.
  const updateBasePosition = useCallback(() => {
    planetCentre.copy(getPlanetSphereCenter(planetRadius));
    up.set(0, 1, 0).applyQuaternion(planetSpinRotation);
    upRef.current.copy(up);
    basePositionRef.current
      .copy(up)
      .multiplyScalar(planetRadius)
      .add(planetCentre);

    helper.set(1, 0, 0);
    if (Math.abs(up.dot(helper)) > 0.9) helper.set(0, 0, 1);
    right.crossVectors(up, helper).normalize();
    forward.crossVectors(up, right).normalize();

    orbitPosition(0, flightEndPoseRef.current);
  }, [
    orbitPosition,
    planetRadius,
    planetCentre,
    up,
    right,
    forward,
    helper,
  ]);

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
    updateBasePosition();
    angleRef.current = 0;
    orbitPosition(0, camera.position);
    const base = basePositionRef.current;
    // The camera's up follows the planet's surface normal: the menu horizon
    // reads level with the tilted planet's surface.
    camera.up.copy(upRef.current);
    camera.lookAt(base.x, base.y, base.z);
    // The orbit's frame freezes at the snap pose: the orbit then runs on it
    // alone, at a constant speed, independent of the planet's turn.
    freezeOrbitFrame();
    useMainMenuIntroStore.getState().startIntroFlight();
    useMainMenuIntroStore.getState().markIntroFinished();
  }, [
    reducedMotion,
    introFinished,
    camera,
    updateBasePosition,
    orbitPosition,
    freezeOrbitFrame,
  ]);

  // Reset the flight clock whenever the player dismisses the title screen.
  useEffect(() => {
    if (introStarted) {
      flightStartRef.current = null;
      flightStartPoseRef.current = null;
    }
  }, [introStarted]);

  useEffect(() => {
    if (!introFinished) return;
    // The flight ends at the orbit's start pose, so the orbit resumes from
    // phase 0 — the hand-off is seamless.
    angleRef.current = 0;
  }, [introFinished]);

  useFrame((_state, delta) => {
    const { angleSpeed } = MAIN_MENU_CAMERA_CONFIG;

    // The board's live world position — the flight's look-at target and the
    // orbit's centre. The board rides the planet's turn, so this moves.
    updateBasePosition();
    const base = basePositionRef.current;

    // The flight has landed: orbit the board's live position.
    if (introFinished) {
      // Constant-speed orbit on the frozen frame: the phase advances at the
      // configured angular speed from the first frame after landing — no
      // ramp, no tracking of the planet's turn.
      angleRef.current += delta * angleSpeed;
      frozenOrbitPosition(angleRef.current, camera.position);
      const orbitBase = orbitBaseRef.current;
      camera.up.copy(orbitUpRef.current);
      camera.lookAt(orbitBase.x, orbitBase.y, orbitBase.z);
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

    // The player dismissed the title screen: glide from the title pose to the
    // board's live position. The planet keeps its own orientation the whole
    // way — the camera moves to the rotating planet, not the planet to the
    // camera; the flight's end pose tracks the board as it turns.
    if (flightStartRef.current === null) {
      flightStartRef.current = performance.now();
      flightStartPoseRef.current = camera.position.clone();
      // The title pose's orientation: the view slerps from here, so the
      // rotation starts exactly where the title screen left it.
      flightStartQuaternionRef.current = camera.quaternion.clone();
    }
    const elapsedSeconds =
      (performance.now() - flightStartRef.current) / 1000;
    const raw = Math.min(elapsedSeconds / durationSeconds, 1);
    const progress = smootherstep(raw);

    const startPose = flightStartPoseRef.current;
    if (startPose) {
      camera.position.lerpVectors(startPose, flightEndPoseRef.current, progress);
    }

    // The view rotates with the flight: slerp the title's orientation into
    // the landing orientation (look at the board's live position, up on the
    // planet's live up) — a slow, continuous rotation instead of a snap, and
    // the camera lands parallel to the planet's surface.
    const startQuaternion = flightStartQuaternionRef.current;
    if (startQuaternion) {
      // The landing orientation: look at the board's live position with the
      // camera's up on the planet's live up.
      orientationScratch.identity();
      camera.up.copy(upRef.current);
      camera.lookAt(base.x, base.y, base.z);
      flightEndQuaternionRef.current.copy(camera.quaternion);

      camera.quaternion
        .copy(startQuaternion)
        .slerp(flightEndQuaternionRef.current, progress);
    }

    // Park the orbit phase exactly where the flight ends, so the hand-off
    // does not snap the camera around.
    if (raw >= 1) {
      angleRef.current = 0;
      // Freeze the orbit's frame at the landing pose: the camera then circles
      // this fixed centre at a constant speed, independent of the planet's
      // turn (the planet keeps spinning beneath — see `PlanetSpin`).
      freezeOrbitFrame();
      useMainMenuIntroStore.getState().markIntroFinished();
    }
  });

  return null;
};
