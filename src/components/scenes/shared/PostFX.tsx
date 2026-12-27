import { Bloom, EffectComposer } from "@react-three/postprocessing";
import { useFrame, useThree } from "@react-three/fiber";
import { FC, useMemo, useRef } from "react";

import { MathUtils, Quaternion, Vector3 } from "three";

import {
  bloomEnabledSelector,
  motionBlurEnabledSelector,
  useSettingsStore,
} from "../../../core/stores/useSettingsStore";
import {
  gameStatusSelector,
  useGameStore,
} from "../../../core/stores/useGameStore";
import {
  introFinishedSelector,
  introStartedSelector,
  useMainMenuIntroStore,
} from "../../../core/stores/useMainMenuIntroStore";
import { useReducedMotion } from "../../../core/hooks/useReducedMotion";
import { isSoftwareRenderer } from "../../../core/utils/isSoftwareRenderer";
import {
  RADIAL_BLUR_ATTACK_LAMBDA,
  RADIAL_BLUR_MAX_OFFSET_UV,
  RADIAL_BLUR_RELEASE_LAMBDA,
  RADIAL_BLUR_STRENGTH_EPSILON,
} from "../../../constants/radialBlur";
import {
  computeRadialBlurStrength,
  RadialBlurEffect,
} from "./RadialBlurEffect";

/**
 * Post-process chain: a Bloom pass (threshold keeps only hot emissives; half
 * resolution to stay cheap) plus a radial blur smearing the view with camera
 * motion. The blur is off under reduced motion / the quality setting and
 * auto-skipped on software renderers; R3F then falls back to the plain render.
 */
export const PostFX: FC = () => {
  const bloomEnabled = useSettingsStore(bloomEnabledSelector);
  const motionBlurEnabled = useSettingsStore(motionBlurEnabledSelector);
  const reducedMotion = useReducedMotion();
  const { camera } = useThree();
  // The landed menu camera rides the planet's surface: it translates with the
  // board (~6 u/s) while the scene stays still relative to it, so the
  // velocity-driven smear would read as a constant wobble. The blur is a
  // game-camera pan/turn feedback — off once the menu camera has landed. The
  // intro flight (still `menu`, flight not yet landed) keeps it: the descent
  // is a real camera move the smear should follow.
  const isMenu = useGameStore(gameStatusSelector) === "menu";
  const introStarted = useMainMenuIntroStore(introStartedSelector);
  const introFinished = useMainMenuIntroStore(introFinishedSelector);
  const menuBlurOff = isMenu && (!introStarted || introFinished);

  // One-shot probe: the rasterizer never changes at runtime.
  const softwareRenderer = useMemo(() => isSoftwareRenderer(), []);

  const radialBlurEffect = useMemo(
    () => new RadialBlurEffect({ offset: 0 }),
    []
  );
  const prevPosition = useRef(new Vector3());
  const prevQuaternion = useRef(new Quaternion());
  const hasPrevCamera = useRef(false);
  const blurStrength = useRef(0);

  // Runs before the composer (priority 0 < 1), so the strength is fresh.
  useFrame((_, delta) => {
    const effect = radialBlurEffect;
    if (softwareRenderer) {
      effect.offset = 0;
      return;
    }

    // Real delta (view time), so the blur follows camera moves even when the
    // world is paused. Two cues: linear speed (panning) and angular velocity
    // (rotating).
    const hasPrev = hasPrevCamera.current;
    const linearVelocity =
      hasPrev && delta > 0
        ? prevPosition.current.distanceTo(camera.position) / delta
        : 0;
    const angle = hasPrev
      ? prevQuaternion.current.angleTo(camera.quaternion)
      : 0;
    const angularVelocity = delta > 0 ? angle / delta : 0;

    // Clear the strength immediately (damping would keep the offset positive),
    // but keep sampling the camera so re-enabling doesn't spike.
    if (reducedMotion || !motionBlurEnabled || menuBlurOff) {
      blurStrength.current = 0;
      effect.offset = 0;
      prevPosition.current.copy(camera.position);
      prevQuaternion.current.copy(camera.quaternion);
      hasPrevCamera.current = true;
      return;
    }

    const target = computeRadialBlurStrength(linearVelocity, angularVelocity);

    // Ease in fast, out slower so the smear lingers ~1–2 frames.
    const lambda =
      target > blurStrength.current
        ? RADIAL_BLUR_ATTACK_LAMBDA
        : RADIAL_BLUR_RELEASE_LAMBDA;
    const next = MathUtils.damp(blurStrength.current, target, lambda, delta);
    blurStrength.current = next;

    // The epsilon only suppresses the *rendered* offset — the shader
    // early-outs at offset 0 so no ring is sampled.
    effect.offset =
      next > RADIAL_BLUR_STRENGTH_EPSILON
        ? next * RADIAL_BLUR_MAX_OFFSET_UV
        : 0;

    prevPosition.current.copy(camera.position);
    prevQuaternion.current.copy(camera.quaternion);
    hasPrevCamera.current = true;
  });

  if (softwareRenderer) return null;

  return (
    <EffectComposer multisampling={4}>
      {bloomEnabled ? (
        <Bloom
          luminanceThreshold={0.7}
          luminanceSmoothing={0.25}
          mipmapBlur
          radius={0.65}
          intensity={0.9}
          resolutionScale={0.5}
        />
      ) : null}
      <primitive object={radialBlurEffect} />
    </EffectComposer>
  );
};
