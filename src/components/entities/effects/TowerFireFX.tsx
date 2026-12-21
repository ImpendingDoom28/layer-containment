import { FC, useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  Sprite,
  SpriteMaterial,
  Vector3,
  type LOD,
  type Object3D,
} from "three";

import type { Tower as TowerInstance } from "../../../core/types/game";
import { gameEvents } from "../../../utils/eventEmitter";
import { GameEvent } from "../../../core/types/enums/events";
import { useSimulationClock } from "../../../core/contexts/SimulationClockContext";
import { useReducedMotion } from "../../../core/hooks/useReducedMotion";

// Walks up the parent chain looking for an ancestor `LOD` (the prepared model
// group wraps it). The driven node lives *inside* a level, so the LOD is an
// ancestor — `findLod` (which searches downward) never reaches it from here.
const findAncestorLod = (node: Object3D): LOD | null => {
  let current: Object3D | null = node;
  while (current) {
    if ((current as Partial<LOD>).isLOD === true) return current as LOD;
    current = current.parent;
  }
  return null;
};

// The muzzle flash is a sub-0.1 s spike: bright on the shot's frame, gone
// within a few frames, so a fast-firing tower reads as a machine gun's
// strobing flash instead of a steady glow.
const FLASH_DURATION = 0.07;
const FLASH_OPACITY = 0.9;
const FLASH_SIZE = 0.22;

// The recoil punch: only the barrel (the turret's barrel node) kicks back
// toward its base along the muzzle axis and shrinks on the shot, then springs
// back over RECOIL_DURATION on an ease-out curve (fast recovery, soft settle,
// exactly at rest when done). The rest of the turret stays put, so the tower
// does not lurch as a whole. The pullback is a fraction of the barrel length
// (the muzzle distance) so short and long barrels both read as the same kick,
// and the shrink bottoms out at RECOIL_MIN_SCALE × the rest scale.
const RECOIL_DURATION = 0.18;
const RECOIL_PULLBACK_FRACTION = 0.15;
const RECOIL_MIN_SCALE = 0.95;

// One radial-gradient texture shared by every tower's flash sprite (a canvas
// glow: white core fading to transparent). Lazily created so importing this
// module in a DOM-less (node) test environment never touches `document`.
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
  /** The tower's accent colour (tints the flash). */
  color: string;
  /** The model's rotating turret node (registered once the model loads). */
  turretNodeRef: { current: Object3D | null };
  /** The barrel node inside the turret that the recoil punch animates. */
  barrelNodeRef: { current: Object3D | null };
  /** Scene tower height (sizes the fallback flash position when no node). */
  towerHeight: number;
};

/**
 * Per-tower firing feedback, driven by the `TOWER_FIRE` game event: a brief
 * additive muzzle-flash sprite at the barrel tip and a one-shot recoil punch
 * (the barrel kicks back toward its base along the muzzle axis and shrinks,
 * then springs back; the rest of the turret stays put).
 *
 * Everything animates in `useFrame` by mutation (no per-shot React state):
 * the event only flips a flag the frame loop consumes, so a shot costs one
 * flag write and a few property writes per frame while the effects decay.
 * Time is the pause-aware simulation clock, so effects freeze with the world
 * on pause. Both effects are skipped under `prefers-reduced-motion`.
 */
export const TowerFireFX: FC<TowerFireFXProps> = ({
  tower,
  color,
  turretNodeRef,
  barrelNodeRef,
  towerHeight,
}) => {
  const { getSimulationTime } = useSimulationClock();
  const reducedMotion = useReducedMotion();

  // The shot's flag: set by the event listener, consumed on the next frame.
  // A flag (rather than recording the event's time) keeps the effect on the
  // simulation clock and correct across the frame-callback ordering.
  const pendingFireRef = useRef(false);
  const lastFireSimTimeRef = useRef(-Infinity);
  // The muzzle point the most recent shot left, in the turret node's local
  // frame. For multi-tube towers (the BRL) the fire event carries the specific
  // tube the shot left, so the flash lands on that tube; for single-muzzle
  // towers it equals the rest muzzle. Null until the first shot (or a shot
  // that fell back to the centre emitter).
  const lastFiredMuzzleRef = useRef<{
    x: number;
    y: number;
    z: number;
  } | null>(null);

  // This FX's own scene group: the flash sprite's fallback anchor while the
  // model is still loading (no turret node to parent to yet).
  const fxGroupRef = useRef<Object3D>(null);
  // The barrel's rest transform (position + scale), captured the first frame
  // the barrel exists so the recoil springs back to exactly the model's rest
  // pose (a fitted model's barrel may carry a non-identity rest transform).
  const barrelRestRef = useRef<{
    position: Vector3;
    scale: number;
  } | null>(null);
  // The per-tower recoil offset (a unit axis from the barrel tip toward its
  // base plus a length in the barrel's rest scale), derived from the muzzle
  // point and the barrel's rest position on the first shot.
  const recoilVecRef = useRef<{ axis: Vector3; length: number } | null>(null);
  // The barrel's same-named nodes in the LOD's other levels: a recoil write
  // on the level-0 barrel is mirrored into the decimated levels (they are the
  // levels the distant camera sees), and the rest-pose restore carries the
  // same pose. Resolved once per barrel node (a rebuilt model swaps it).
  const barrelMirrorsRef = useRef<Object3D[] | null>(null);
  const barrelMirrorKeyRef = useRef<Object3D | null>(null);
  // The model's `LOD`: the muzzle flash must stay visible when a distant level
  // is selected, so the sprite is re-parented into the active level (the `LOD`
  // hides the inactive levels, and the sprite parented to the level-0 turret
  // would vanish with it). Resolved from the turret independently of the
  // barrel — a tower without a `barrelNode` (the BRL) still needs the active
  // level for the flash.
  const modelLodRef = useRef<LOD | null>(null);
  const modelLodKeyRef = useRef<Object3D | null>(null);

  const ensureModelLod = (node: Object3D): void => {
    if (modelLodKeyRef.current === node) return;
    modelLodKeyRef.current = node;
    modelLodRef.current = findAncestorLod(node);
  };

  const ensureBarrelMirrors = (barrel: Object3D): void => {
    if (barrelMirrorKeyRef.current === barrel) return;
    barrelMirrorKeyRef.current = barrel;
    const lod = modelLodRef.current;
    // The mirrors live in the LOD's *other* levels, resolved by name from the
    // LOD itself: `findLod` only searches downward, and the barrel sits inside
    // level 0, so the LOD is an ancestor here, not a descendant of the barrel.
    if (!lod || lod.levels.length < 2) {
      barrelMirrorsRef.current = null;
      return;
    }
    const mirrors: Object3D[] = [];
    for (let i = 1; i < lod.levels.length; i++) {
      const mirror = lod.levels[i].object.getObjectByName(barrel.name);
      if (mirror) mirrors.push(mirror);
    }
    barrelMirrorsRef.current = mirrors.length > 0 ? mirrors : null;
  };

  // Copies the level-0 barrel's recoil pose (position + scale) into the LOD's
  // other levels so the distant camera sees the same kick.
  const copyBarrelPose = (): void => {
    const barrel = barrelNodeRef.current;
    const mirrors = barrelMirrorsRef.current;
    if (!barrel || !mirrors) return;
    for (const mirror of mirrors) {
      mirror.position.copy(barrel.position);
      mirror.scale.copy(barrel.scale);
    }
  };

  // Per-tower muzzle-flash sprite: the radial texture is shared, the material
  // is per-tower (each tower's flash decays on its own shot).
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

  // Listen for this tower's shots. The listener only flips a flag (the event
  // fires from the simulation's frame loop; consuming it in the next
  // `useFrame` keeps the effect on the simulation clock).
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

    // Resolve the model's `LOD` (from the turret, which every tower has) and
    // the barrel's cross-level mirrors first, so both the sprite anchoring and
    // the recoil writes below read the current model's LOD (a rebuilt model
    // swaps the nodes and re-resolves on this frame).
    if (node) ensureModelLod(node);
    if (barrel) ensureBarrelMirrors(barrel);

    // Keep the flash sprite at the muzzle that fired: parented to the turret
    // node, which carries the aim rotation (the muzzle point is in the turret
    // node's local frame — the same source of truth as the projectile spawn,
    // which transforms it by the turret's live world matrix). For multi-tube
    // towers the event carries the specific tube the shot left, so the flash
    // moves with the round-robin tube. While the model is still loading (no
    // node) or before the first shot (no muzzle yet), it falls back to the
    // centre emitter (the same height the projectile falls back to).
    //
    // When the model renders through an `LOD` and a *distant* level is
    // selected, the sprite is re-parented into the active level instead: the
    // `LOD` hides the inactive levels, so the sprite parented to the level-0
    // turret would vanish with it. The level-0 and the active level's turret
    // nodes carry the same authored pose (the idle rig and the sim mirror the
    // level-0 turret pose into every level), so the muzzle point stays valid.
    const firedMuzzle = lastFiredMuzzleRef.current ?? tower.muzzle?.muzzle;
    if (node && firedMuzzle) {
      const lod = modelLodRef.current;
      // Resolve the active level against the *current* camera: `LOD.update`
      // otherwise runs later in the render (the renderer auto-updates the LOD
      // in `projectObject`), so a threshold crossed during the flash window
      // would leave the sprite anchored to the level the previous frame
      // selected — which the render then hides. `LOD.update` reads the camera's
      // and the LOD's `matrixWorld`, which still hold the previous render's
      // values here, so refresh both (camera + LOD only — not the whole scene)
      // before updating. The refresh is idempotent: the same camera picks the
      // same level in the render's own update.
      if (lod) {
        state.camera.updateMatrixWorld();
        lod.updateWorldMatrix(true, false);
        lod.update(state.camera);
      }
      const activeLevel =
        lod && lod.levels.length > 1
          ? (lod.levels[lod.getCurrentLevel()]?.object ?? null)
          : null;
      const spriteAnchor =
        lod && activeLevel && activeLevel !== lod.levels[0].object
          ? (activeLevel.getObjectByName(node.name) ?? node)
          : node;
      if (sprite.parent !== spriteAnchor) {
        if (sprite.parent) sprite.parent.remove(sprite);
        spriteAnchor.add(sprite);
      }
      if (
        sprite.position.x !== firedMuzzle.x ||
        sprite.position.y !== firedMuzzle.y ||
        sprite.position.z !== firedMuzzle.z
      ) {
        sprite.position.set(firedMuzzle.x, firedMuzzle.y, firedMuzzle.z);
      }
    } else if (sprite.parent !== fxGroupRef.current) {
      // Also runs while the sprite is still unparented (a shot fired before
      // the model loaded, or after a load failure): it must be attached to
      // the fallback anchor, not skipped.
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

    // Recoil punch on the barrel only: it kicks back toward its base along
    // the muzzle axis and shrinks on the shot, then springs back on an
    // ease-out cubic (fast recovery, soft settle, exactly at rest when done).
    // The rest of the turret is untouched.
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
          // Recoil pulls the barrel tip back toward its own pivot (base), not
          // the turret origin: the muzzle point is in the turret node's frame
          // (same as the barrel's rest position), so the tip → base direction
          // is `rest.position − muzzle`.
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
        // axis points from the tip toward the base, so adding the offset
        // pulls the tip back; (1 − ease) is 1 on the shot and → 0 as it
        // springs to rest.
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
      copyBarrelPose();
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
      copyBarrelPose();
    }

    // Muzzle flash: bright on the shot's frame, gone within a few frames.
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
