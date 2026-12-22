import { BlendFunction, Effect, EffectAttribute } from "postprocessing";
import { MathUtils, Uniform } from "three";

import {
  RADIAL_BLUR_ANGULAR_MAX_RAD_S,
  RADIAL_BLUR_ANGULAR_THRESHOLD_RAD_S,
  RADIAL_BLUR_LINEAR_MAX_UNITS_S,
  RADIAL_BLUR_LINEAR_THRESHOLD_UNITS_S,
} from "../../../constants/radialBlur";

/**
 * Cheap radial blur: samples are re-averaged along rays from screen center;
 * `uOffset` 0 makes it a no-op (how it is gated). The `CONVOLUTION` attribute
 * makes it run first in a shared `EffectPass` so the ring reads the
 * un-blurred scene.
 */
const FRAGMENT_SHADER = /* glsl */ `
uniform float uOffset;

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  // uOffset 0 skips the ring sampling (a uniform branch is free on all GPUs).
  if (uOffset <= 0.0) {
    outputColor = inputColor;
    return;
  }
  vec2 dir = uv - 0.5;
  // 9 taps averaged over 9 so a uniform image keeps its brightness.
  vec4 color = texture2D(inputBuffer, uv).rgba;
  for (int i = 1; i < 9; i++) {
    float t = float(i) * 0.125;
    color += texture2D(inputBuffer, uv + dir * uOffset * t).rgba;
  }
  outputColor = color / 9.0;
}
`;

export type RadialBlurEffectOptions = {
  /** Peak radial smear in screen-space UV. */
  offset?: number;
};

export class RadialBlurEffect extends Effect {
  private offsetUniform: Uniform<number>;

  constructor({ offset = 0 }: RadialBlurEffectOptions) {
    const offsetUniform = new Uniform(offset);
    super("RadialBlurEffect", FRAGMENT_SHADER, {
      blendFunction: BlendFunction.NORMAL,
      attributes: EffectAttribute.CONVOLUTION,
      uniforms: new Map([["uOffset", offsetUniform]]),
    });
    this.offsetUniform = offsetUniform;
  }

  /** Radial smear in screen-space UV. */
  get offset(): number {
    return this.offsetUniform.value;
  }

  set offset(value: number) {
    this.offsetUniform.value = value;
  }
}

/** Smoothstep ramp: crisp below `threshold`, fully smeared at `max`. */
const smoothstepRamp = (
  value: number,
  threshold: number,
  max: number
): number => {
  if (max <= threshold) {
    return 0;
  }
  const x = MathUtils.clamp((value - threshold) / (max - threshold), 0, 1);
  return MathUtils.smoothstep(x, 0, 1);
};

/** The larger of the linear and angular smoothstep ramps (0..1 strength). */
export const computeRadialBlurStrength = (
  linearUnitsPerSec: number,
  angularRadPerSec: number
): number =>
  Math.max(
    smoothstepRamp(
      linearUnitsPerSec,
      RADIAL_BLUR_LINEAR_THRESHOLD_UNITS_S,
      RADIAL_BLUR_LINEAR_MAX_UNITS_S
    ),
    smoothstepRamp(
      angularRadPerSec,
      RADIAL_BLUR_ANGULAR_THRESHOLD_RAD_S,
      RADIAL_BLUR_ANGULAR_MAX_RAD_S
    )
  );
