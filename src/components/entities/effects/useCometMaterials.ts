import { useLayoutEffect, useMemo } from "react";
import {
  AdditiveBlending,
  Color,
  DoubleSide,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SpriteMaterial,
} from "three";

import { getGlowTexture } from "./primitives/glowTextures";
import { TAIL_SEGMENTS } from "./cometFlight";

const COMET_TRAIL_COLOR = new Color("#8be9fd");
const FLAME_CORE_COLOR = new Color("#fff3c4");
const FLAME_GLOW_COLOR = new Color("#ff8c3a");
const ROCK_COLOR = new Color("#6f6a61");
const ROCK_LIT_COLOR = new Color("#a89c8c");
const IMPACT_COLOR = new Color("#ffd9a0");

export const useCometMaterials = () => {
  // The rocky body: darker base color so lit faces read as facets.
  const rockMaterial = useMemo(
    () =>
      new MeshStandardMaterial({
        color: ROCK_COLOR,
        emissive: ROCK_LIT_COLOR,
        emissiveIntensity: 0.06,
        roughness: 0.95,
        metalness: 0,
        flatShading: true,
      }),
    []
  );

  // Flame core/glow: per-strike materials so they can flicker independently.
  const flameCoreMaterial = useMemo(
    () =>
      new SpriteMaterial({
        map: getGlowTexture(),
        color: FLAME_CORE_COLOR,
        transparent: true,
        opacity: 0,
        blending: AdditiveBlending,
        depthWrite: false,
      }),
    []
  );
  const flameGlowMaterial = useMemo(
    () =>
      new SpriteMaterial({
        map: getGlowTexture(),
        color: FLAME_GLOW_COLOR,
        transparent: true,
        opacity: 0,
        blending: AdditiveBlending,
        depthWrite: false,
      }),
    []
  );

  // Tail materials are per-strike; the texture is shared.
  const tailMaterials = useMemo(
    () =>
      Array.from(
        { length: TAIL_SEGMENTS },
        () =>
          new SpriteMaterial({
            map: getGlowTexture(),
            color: COMET_TRAIL_COLOR,
            transparent: true,
            opacity: 0,
            blending: AdditiveBlending,
            depthWrite: false,
          })
      ),
    []
  );

  // Impact fireball: the shared radial glow, tinted warm.
  const fireballMaterial = useMemo(
    () =>
      new SpriteMaterial({
        map: getGlowTexture(),
        color: IMPACT_COLOR,
        transparent: true,
        opacity: 0,
        blending: AdditiveBlending,
        depthWrite: false,
      }),
    []
  );

  // Impact ripple: per-strike material; shared geometry.
  const rippleMaterial = useMemo(
    () =>
      new MeshBasicMaterial({
        color: IMPACT_COLOR,
        transparent: true,
        opacity: 0,
        blending: AdditiveBlending,
        depthWrite: false,
        side: DoubleSide,
      }),
    []
  );

  // Debris: one shared material — all shards fade on the same timeline.
  const shardMaterial = useMemo(
    () =>
      new MeshStandardMaterial({
        color: new Color("#8a7f72"),
        roughness: 0.9,
        metalness: 0,
        flatShading: true,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
    []
  );
  useLayoutEffect(
    () => () => {
      rockMaterial.dispose();
      flameCoreMaterial.dispose();
      flameGlowMaterial.dispose();
      for (const material of tailMaterials) material.dispose();
      fireballMaterial.dispose();
      rippleMaterial.dispose();
      shardMaterial.dispose();
    },
    [
      rockMaterial,
      flameCoreMaterial,
      flameGlowMaterial,
      tailMaterials,
      fireballMaterial,
      rippleMaterial,
      shardMaterial,
    ]
  );

  return {
    rockMaterial,
    flameCoreMaterial,
    flameGlowMaterial,
    tailMaterials,
    fireballMaterial,
    rippleMaterial,
    shardMaterial,
  };
};
