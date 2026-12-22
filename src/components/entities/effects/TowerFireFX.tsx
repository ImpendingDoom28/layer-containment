import { FC, useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  Sprite,
  SpriteMaterial,
  Vector3,
  type Object3D,
} from "three";

import type { Tower as TowerInstance } from "../../../core/types/game";
import { gameEvents } from "../../../utils/eventEmitter";
import { GameEvent } from "../../../core/types/enums/events";
import { useSimulationClock } from "../../../core/contexts/SimulationClockContext";
import { useReducedMotion } from "../../../core/hooks/useReducedMotion";

// Sub-0.1s flash spike; strobes under fast fire.
const FLASH_DURATION = 0.07;
const FLASH_OPACITY = 0.9;
const FLASH_SIZE = 0.22;

// Recoil: the barrel kicks back toward its base along the muzzle axis and
// shrinks, then springs back on an ease-out curve. Pullback is a fraction of
// barrel length so short/long barrels read as the same kick.
const RECOIL_DURATION = 0.18;
const RECOIL_PULLBACK_FRACTION = 0.15;
const RECOIL_MIN_SCALE = 0.95;

// Shared radial-gradient texture. Lazily created so importing in a DOM-less
// (node) test environment never touches `document`.
let flashTexture: CanvasTexture | null = null;
const getFlashTexture = (): CanvasTexture | null => {
  if (flashTexture) return flashTexture;
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.25, "rgba(255,255,255,0.9)");
  gradient.addColorStop(0.6, "rgba(255,255,255,0.35)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  flashTexture = new CanvasTexture(canvas);
  return flashTexture;
};

type TowerFireFXProps = {
  tower: TowerInstance;
  color: string;
  turretNodeRef: { current: Object3D | null };
  barrelNodeRef: { current: Object3D | null };
  towerHeight: number;
};

/** Per-tower firing feedback driven by the `TOWER_FIRE` event. Animates in
 * `useFrame` by mutation (no per-shot React state); time is the pause-aware
 * simulation clock. Both effects are skipped under `prefers-reduced-motion`. */
export const TowerFireFX: FC<TowerFireFXProps> = ({
  tower,
  color,
  turretNodeRef,
  barrelNodeRef,
  towerHeight,
}) => {
  const { getSimulationTime } = useSimulationClock();
  const reducedMotion = useReducedMotion();

  // A flag (rather than recording the event's time) keeps the effect on the
  // simulation clock.
  const pendingFireRef = useRef(false);
  const lastFireSimTimeRef = useRef(-Infinity);
  // The muzzle point the most recent shot left, in the turret node's local
  // frame. Null until the first shot.
  const lastFiredMuzzleRef = useRef<{
    x: number;
    y: number;
    z: number;
  } | null>(null);

  // Fallback anchor while the model is still loading.
  const fxGroupRef = useRef<Object3D>(null);
  // Barrel's rest transform, captured the first frame it exists (a fitted
  // model's barrel may carry a non-identity rest transform).
  const barrelRestRef = useRef<{
    position: Vector3;
    scale: number;
  } | null>(null);
  // Recoil offset: axis from barrel tip toward base plus length.
  const recoilVecRef = useRef<{ axis: Vector3; length: number } | null>(null);

  // Per-tower material: each tower's flash decays on its own shot.
  const spriteMaterial = useMemo(() => {
    const tint = new Color("#ffffff").lerp(new Color(color), 0.3);
    return new SpriteMaterial({
      map: getFlashTexture(),
      color: tint,
      transparent: true,
      opacity: 0,
      blending: AdditiveBlending,
      depthWrite: false,
    });
  }, [color]);
  const flashSprite = useMemo(() => {
    const sprite = new Sprite(spriteMaterial);
    sprite.visible = false;
    sprite.scale.setScalar(FLASH_SIZE);
    return sprite;
  }, [spriteMaterial]);
  useEffect(
    () => () => {
      if (flashSprite.parent) flashSprite.parent.remove(flashSprite);
      spriteMaterial.dispose();
    },
    [flashSprite, spriteMaterial]
  );

  // The listener only flips a flag.
  useEffect(() => {
    const towerId = tower.id;
    const onFire = (data: {
      towerId?: number;
      muzzleLocal?: { x: number; y: number; z: number } | null;
    }) => {
      if (data && data.towerId === towerId) {
        pendingFireRef.current = true;
        lastFiredMuzzleRef.current = data.muzzleLocal ?? null;
      }
    };
    gameEvents.on(GameEvent.TOWER_FIRE, onFire);
    return () => {
      gameEvents.off(GameEvent.TOWER_FIRE, onFire);
    };
  }, [tower.id]);

  useFrame((state) => {
    const simTime = getSimulationTime(state.clock.elapsedTime);
    if (pendingFireRef.current) {
      pendingFireRef.current = false;
      lastFireSimTimeRef.current = simTime;
    }
    const ft = simTime - lastFireSimTimeRef.current;

    const node = turretNodeRef.current;
    const barrel = barrelNodeRef.current;
    const sprite = flashSprite;

    // Keep the flash sprite at the muzzle that fired, parented to the turret
    // node (which carries the aim rotation). Falls back to the centre emitter
    // while the model is still loading.
    const firedMuzzle = lastFiredMuzzleRef.current ?? tower.muzzle?.muzzle;
    if (node && firedMuzzle) {
      if (sprite.parent !== node) {
        if (sprite.parent) sprite.parent.remove(sprite);
        node.add(sprite);
      }
      if (
        sprite.position.x !== firedMuzzle.x ||
        sprite.position.y !== firedMuzzle.y ||
        sprite.position.z !== firedMuzzle.z
      ) {
        sprite.position.set(firedMuzzle.x, firedMuzzle.y, firedMuzzle.z);
      }
    } else if (sprite.parent !== fxGroupRef.current) {
      // Must be attached to the fallback anchor, not skipped.
      if (sprite.parent) sprite.parent.remove(sprite);
      if (fxGroupRef.current) {
        fxGroupRef.current.add(sprite);
        sprite.position.set(
          0,
          tower.type === "laser" ? towerHeight * 0.5 : towerHeight * 0.7,
          0
        );
      }
    }

    // Recoil punch on the barrel only; the rest of the turret is untouched.
    const recoilActive =
      !reducedMotion && barrel !== null && ft < RECOIL_DURATION;
    if (recoilActive) {
      if (barrelRestRef.current === null) {
        const muzzle = tower.muzzle?.muzzle;
        const rest = {
          position: barrel.position.clone(),
          scale: barrel.scale.x,
        };
          barrelRestRef.current = rest;
          if (muzzle) {
            // Recoil pulls the tip back toward its own pivot (base): the
            // tip → base direction is `rest.position − muzzle`.
            const toTip = new Vector3(
            muzzle.x - rest.position.x,
            muzzle.y - rest.position.y,
            muzzle.z - rest.position.z
          );
          const length = toTip.length() * RECOIL_PULLBACK_FRACTION * rest.scale;
          const axis =
            toTip.length() > 0
              ? toTip.clone().multiplyScalar(-1).normalize()
              : new Vector3();
          recoilVecRef.current = { axis, length };
        }
      }
      const rest = barrelRestRef.current;
      const recoil = recoilVecRef.current;
      const p = ft / RECOIL_DURATION;
      const ease = 1 - (1 - p) ** 3;
      if (recoil) {
        // axis points from tip toward base; (1 − ease) is 1 on the shot.
        const kick = recoil.length * (1 - ease);
        barrel.position.set(
          rest.position.x + recoil.axis.x * kick,
          rest.position.y + recoil.axis.y * kick,
          rest.position.z + recoil.axis.z * kick
        );
      }
      barrel.scale.setScalar(
        rest.scale * (RECOIL_MIN_SCALE + (1 - RECOIL_MIN_SCALE) * ease)
      );
    } else if (barrel && barrelRestRef.current) {
      const rest = barrelRestRef.current;
      if (
        barrel.position.x !== rest.position.x ||
        barrel.position.y !== rest.position.y ||
        barrel.position.z !== rest.position.z
      ) {
        barrel.position.copy(rest.position);
      }
      if (barrel.scale.x !== rest.scale) {
        barrel.scale.setScalar(rest.scale);
      }
    }

    // Muzzle flash.
    const flashActive = !reducedMotion && ft < FLASH_DURATION;
    if (flashActive) {
      const p = ft / FLASH_DURATION;
      sprite.visible = true;
      spriteMaterial.opacity = FLASH_OPACITY * (1 - p);
      sprite.scale.setScalar(FLASH_SIZE * (0.7 + 0.3 * (1 - p)));
    } else if (sprite.visible) {
      sprite.visible = false;
    }
  });

  return <group ref={fxGroupRef} />;
};

TowerFireFX.displayName = "TowerFireFX";
