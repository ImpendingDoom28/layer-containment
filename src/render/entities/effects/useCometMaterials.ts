import { useLayoutEffect, useMemo } from "react";
import {
  DoubleSide,
  MeshStandardMaterial,
  ShaderMaterial,
  SpriteMaterial,
  Vector3,
} from "three";

import { getGlowTexture } from "./primitives/glowTextures";
import { transparentEffectProps } from "./primitives/emissiveMaterial";
import {
  rockFragment,
  rockVertex,
  impactFragment,
  wakeFragment,
  wakeVertex,
} from "./cometShaders";

export const useCometMaterials = (incoming: Vector3) => {
  const materials = useMemo(() => {
    const uniforms = {
      uTime: { value: 0 },
      uImpact: { value: 0 },
      uIncoming: { value: incoming },
      uLeading: { value: new Vector3() },
      uDetail: { value: 0 },
      uReduced: { value: 0 },
    };
    const rock = new ShaderMaterial({
      uniforms,
      vertexShader: rockVertex,
      fragmentShader: rockFragment,
    });
    const wake = new ShaderMaterial({
      ...transparentEffectProps(1, "additive"),
      uniforms,
      side: DoubleSide,
      forceSinglePass: true,
      vertexShader: wakeVertex,
      fragmentShader: wakeFragment,
    });
    const dust = new ShaderMaterial({
      ...transparentEffectProps(1),
      uniforms,
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: impactFragment,
    });
    const fire = new SpriteMaterial({
      ...transparentEffectProps(1, "additive"),
      color: "#ff812d",
      map: getGlowTexture(),
    });
    const chips = new MeshStandardMaterial({
      flatShading: true,
      roughness: 0.9,
    });
    return { rock, wake, fire, dust, chips, uniforms };
  }, [incoming]);

  useLayoutEffect(
    () => () => {
      const { rock, wake, fire, dust, chips } = materials;
      rock.dispose();
      wake.dispose();
      fire.dispose();
      dust.dispose();
      chips.dispose();
    },
    [materials]
  );
  return materials;
};
