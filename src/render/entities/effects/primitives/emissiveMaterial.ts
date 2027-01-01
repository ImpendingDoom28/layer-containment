import {
  AdditiveBlending,
  NormalBlending,
  type ColorRepresentation,
  type MeshStandardMaterialParameters,
} from "three";

/** Test transparent effects against opaque geometry and preserve the depth buffer. */
export const transparentEffectProps = (
  opacity: number,
  blend: "alpha" | "additive" = "alpha"
) => ({
  opacity,
  transparent: true,
  depthTest: true,
  depthWrite: false,
  blending: blend === "alpha" ? NormalBlending : AdditiveBlending,
});

export const emissiveMaterialProps = (
  color: ColorRepresentation,
  emissiveIntensity: number,
  opacity: number
): MeshStandardMaterialParameters => ({
  ...transparentEffectProps(opacity),
  color,
  emissive: color,
  emissiveIntensity,
});
