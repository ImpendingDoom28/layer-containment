import { FC, useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  Color,
  CylinderGeometry,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  Sprite,
  SpriteMaterial,
  Vector3,
  type LOD,
  type Object3D,
} from "three";

import {
  isLaserDischarging,
  LASER_CHARGE_DURATION,
  LASER_DISCHARGE_DURATION,
} from "../../../game/constants/laserCharge";
import {
  BEAM_EMISSIVE_INTENSITY,
  BEAM_OPACITY,
  BEAM_RADIUS,
} from "../../graphics/beamAppearance";
import {
  createLaserChargeParticles,
  updateLaserChargeParticles,
} from "./laserChargeParticles";
import { getFlashTexture } from "./primitives/glowTextures";
import { createSniperCaseEjection } from "./sniperCaseEjection";
import {
  SNIPER_BULLET_LENGTH,
  SNIPER_BULLET_SEAT_GAP,
  sniperBulletGeometry,
  sniperBulletMaterial,
} from "../../graphics/sniperRound";
import type { Tower as TowerInstance } from "../../../game/types/game";
import { gameEvents } from "../../../shared/eventEmitter";
import { GameEvent } from "../../../game/types/enums/events";
import { useSimulationClock } from "../../contexts/SimulationClockContext";
import { useReducedMotion } from "../../../app/hooks/useReducedMotion";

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

// Sub-0.1s flash spike; strobes under fast fire.
const FLASH_DURATION = 0.07;
const FLASH_OPACITY = 0.9;
const FLASH_SIZE = 0.22;
const innerBeamGeometry = new CylinderGeometry(1, 1, 1, 8).rotateX(Math.PI / 2);
const scratch = new Vector3();

// The barrel kicks back toward its pivot along the muzzle axis and eases
// back to rest. Scale the pullback by barrel length.
const RECOIL_DURATION = 0.18;
const SNIPER_RECOIL_HOLD = 0.1;
const SNIPER_RECOIL_DURATION = 0.85;
const RECOIL_PULLBACK_FRACTION = 0.15;
const RECOIL_MIN_SCALE = 0.95;

// Shared radial-gradient texture. Lazily created so importing in a DOM-less
// (node) test environment never touches `document`.

type TowerFireFXProps = {
  tower: TowerInstance;
  color: string;
  turretNodeRef: { current: Object3D | null };
  barrelNodeRef: { current: Object3D | null };
  towerHeight: number;
  getLaserChargeStartedAt?: (towerId: number) => number;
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
  getLaserChargeStartedAt,
}) => {
  const { getSimulationTime, getCombatTime } = useSimulationClock();
  const reducedMotion = useReducedMotion();

  // A flag (rather than recording the event's time) keeps the effect on the
  // simulation clock.
  const pendingFireRef = useRef(false);
  const lastFireSimTimeRef = useRef(-Infinity);
  const laserFiredAtRef = useRef<number | undefined>(undefined);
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

  const innerBeam = useMemo(
    () =>
      tower.type === "laser"
        ? new Mesh(
            innerBeamGeometry,
            new MeshStandardMaterial({
              color,
              emissive: color,
              emissiveIntensity: BEAM_EMISSIVE_INTENSITY,
              transparent: true,
              opacity: BEAM_OPACITY,
              toneMapped: false,
            })
          )
        : null,
    [color, tower.type]
  );
  const chargeParticles = useMemo(
    () =>
      tower.type === "laser" && !reducedMotion
        ? createLaserChargeParticles()
        : null,
    [tower.type, reducedMotion]
  );
  const caseEjection = useMemo(
    () =>
      tower.type === "sniper" && !reducedMotion
        ? createSniperCaseEjection()
        : null,
    [tower.type, reducedMotion]
  );
  const loadedBullet = useMemo(() => {
    if (tower.type !== "sniper") return null;
    const bullet = new Mesh(sniperBulletGeometry, sniperBulletMaterial);
    bullet.name = "SniperLoadedRound";
    bullet.rotation.x = Math.PI / 2;
    bullet.raycast = () => null;
    return bullet;
  }, [tower.type]);
  useEffect(
    () => () => {
      loadedBullet?.removeFromParent();
    },
    [loadedBullet]
  );
  useEffect(() => caseEjection?.dispose, [caseEjection]);
  useEffect(
    () => () => {
      innerBeam?.removeFromParent();
      innerBeam?.material.dispose();
    },
    [innerBeam]
  );
  useEffect(
    () => () => {
      chargeParticles?.removeFromParent();
      chargeParticles?.dispose();
      chargeParticles?.material.dispose();
    },
    [chargeParticles]
  );

  // Capture the shot here and update its scene objects in the frame loop.
  useEffect(() => {
    const towerId = tower.id;
    const onFire = (data: {
      towerId?: number;
      laserFiredAt?: number;
      muzzleLocal?: { x: number; y: number; z: number } | null;
    }) => {
      if (data && data.towerId === towerId) {
        pendingFireRef.current = true;
        laserFiredAtRef.current = data.laserFiredAt;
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
    const fired = pendingFireRef.current;
    if (fired) {
      pendingFireRef.current = false;
      lastFireSimTimeRef.current = simTime;
    }
    const ft = simTime - lastFireSimTimeRef.current;
    const combatTime = innerBeam
      ? getCombatTime(state.clock.elapsedTime)
      : simTime;
    const dischargeAge =
      laserFiredAtRef.current === undefined
        ? ft
        : combatTime - laserFiredAtRef.current;
    const discharging =
      laserFiredAtRef.current === undefined
        ? ft >= 0 && ft < LASER_DISCHARGE_DURATION
        : dischargeAge >= 0 &&
          isLaserDischarging(laserFiredAtRef.current, combatTime);

    const node = turretNodeRef.current;
    const barrel = barrelNodeRef.current;
    const sprite = flashSprite;
    let activeTurret = node;
    if (innerBeam) innerBeam.visible = false;
    if (chargeParticles) chargeParticles.visible = false;

    // Resolve the model's `LOD` and the barrel's cross-level mirrors first,
    // so both the sprite anchoring and the recoil writes below read the
    // current model's LOD.
    if (node) ensureModelLod(node);
    if (barrel) ensureBarrelMirrors(barrel);

    // Keep the flash sprite at the muzzle that fired, parented to the turret
    // node (which carries the aim rotation). Falls back to the centre emitter
    // while the model is still loading. When an `LOD` is active, the sprite
    // is re-parented into the active level (the LOD hides inactive levels).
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
      activeTurret = spriteAnchor;
      if (sprite.parent !== spriteAnchor) {
        if (sprite.parent) sprite.parent.remove(sprite);
        spriteAnchor.add(sprite);
      }
      if (innerBeam && discharging) {
        const emitter = spriteAnchor.getObjectByName("Laser_CoreEmitter");
        if (emitter) {
          const start = spriteAnchor.worldToLocal(
            emitter.getWorldPosition(innerBeam.position)
          );
          const length = firedMuzzle.z - start.z;
          if (length > 0) {
            innerBeam.position.set(
              firedMuzzle.x,
              firedMuzzle.y,
              start.z + length / 2
            );
            const radius = BEAM_RADIUS / spriteAnchor.getWorldScale(scratch).x;
            innerBeam.scale.set(radius, radius, length);
            if (innerBeam.parent !== spriteAnchor) spriteAnchor.add(innerBeam);
            innerBeam.visible = true;
          }
        }
      }
      if (chargeParticles) {
        const chargeAt = getLaserChargeStartedAt?.(tower.id) ?? -1;
        const charge =
          chargeAt < 0
            ? 0
            : MathUtils.clamp(
                (combatTime - chargeAt) / LASER_CHARGE_DURATION,
                0,
                1
              );
        if (charge > 0 || discharging) {
          const core = spriteAnchor.getObjectByName("Laser_CoreLens");
          if (core) {
            if (chargeParticles.parent !== spriteAnchor)
              spriteAnchor.add(chargeParticles);
            const center = spriteAnchor.worldToLocal(
              core.getWorldPosition(scratch)
            );
            updateLaserChargeParticles(
              chargeParticles,
              center,
              firedMuzzle,
              charge,
              dischargeAge
            );
          }
        }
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

    const isSniper = tower.type === "sniper";
    const recoilDuration = isSniper ? SNIPER_RECOIL_DURATION : RECOIL_DURATION;
    // The Laser charges and discharges through a fixed aperture.
    const recoilActive =
      tower.type !== "laser" &&
      !reducedMotion &&
      barrel !== null &&
      ft < recoilDuration;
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
      // The Sniper pauses at full kick, then accelerates into its return
      // and slows before it seats.
      const ease = isSniper
        ? MathUtils.smoothstep(ft, SNIPER_RECOIL_HOLD, recoilDuration)
        : 1 - (1 - ft / recoilDuration) ** 3;
      if (recoil) {
        // axis points from tip toward base; (1 − ease) is 1 on the shot.
        const kick = recoil.length * (1 - ease);
        barrel.position.set(
          rest.position.x + recoil.axis.x * kick,
          rest.position.y + recoil.axis.y * kick,
          rest.position.z + recoil.axis.z * kick
        );
      }
      // The Sniper rails slide as one rigid assembly.
      if (!isSniper) {
        barrel.scale.setScalar(
          rest.scale * (RECOIL_MIN_SCALE + (1 - RECOIL_MIN_SCALE) * ease)
        );
      }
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

    if (caseEjection) {
      if (fired && barrel && fxGroupRef.current) {
        caseEjection.launch(barrel, fxGroupRef.current);
      }
      caseEjection.update(ft);
    }

    if (loadedBullet) {
      loadedBullet.visible = false;
      const muzzle = tower.muzzle?.muzzle;
      if (
        node &&
        activeTurret &&
        barrel &&
        muzzle &&
        ft >= SNIPER_RECOIL_DURATION
      ) {
        const activeBarrel =
          activeTurret === node
            ? barrel
            : activeTurret.getObjectByName(barrel.name);
        if (activeBarrel) {
          if (loadedBullet.parent !== activeBarrel) {
            activeBarrel.add(loadedBullet);
            loadedBullet.position.set(muzzle.x, muzzle.y, muzzle.z);
            activeBarrel.worldToLocal(
              activeTurret.localToWorld(loadedBullet.position)
            );
            loadedBullet.position.z -=
              SNIPER_BULLET_LENGTH + SNIPER_BULLET_SEAT_GAP;
          }
          loadedBullet.visible = true;
        }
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
