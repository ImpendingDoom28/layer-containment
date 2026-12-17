import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Quaternion } from "three";

import { useGameStore } from "../../../core/stores/useGameStore";
import { useLevelStatics } from "../../../core/hooks/useLevelStatics";
import { gameEvents } from "../../../utils/eventEmitter";
import { GameEvent } from "../../../core/types/enums/events";
import {
  getPlanetRadius,
  flatCombatPointToWorldPosition,
  flatFieldToSphereSurface,
  getSurfaceQuaternion,
} from "../../../utils/planetSurfaceMapping";
import { useReducedMotion } from "../../../core/hooks/useReducedMotion";
import { useNextId } from "../../../core/hooks/utils/useNextId";
import { getCssColorValue } from "../../ui/lib/cssUtils";
import { useTranslationInCanvas } from "../../../core/i18n/useTranslationInCanvas";

import { Effect } from "./Effect";
import { FloatingTexts, type FloatingTextsHandle } from "./FloatingTexts";
import { RocketExplosionFX } from "./RocketExplosionFX";
import { DustBurstFX, DustBurstPrewarm } from "./DustBurstFX";
import { DROP_DURATION } from "./towerPlacementRig";

const MAX_ACTIVE_BURSTS = 8;
const BURST_DURATION = 0.5;
// The BRL fires from a single tower at a 4s cadence, so a couple of
// overlapping rockets is the real-world ceiling; cap the live explosion list
// just in case several land on the same frame.
const MAX_ACTIVE_EXPLOSIONS = 6;
// A player places towers one at a time; a handful of overlapping dust bursts
// is the real-world ceiling, so cap the live list just in case.
const MAX_ACTIVE_PLACEMENTS = 8;
const REWARD_TEXT_HEIGHT = 0.45;
// Matches the missing-out upgrade indicator color (public/configs/game.json).
const DODGE_TEXT_COLOR = "#38bdf8";
// The dust a placed tower kicks up uses the colour of the tiles it lands on
// (the scene land base), so the burst reads as the ground being kicked up
// rather than a foreign puff of sand.
const DUST_COLOR_TOKEN = "scene-gray-700" as const;

type Burst = {
  id: number;
  position: [number, number, number];
  color: string;
};

type RocketExplosion = {
  id: number;
  position: [number, number, number];
  quaternion: Quaternion;
  radius: number;
  color: string;
};

type PlacementDust = {
  id: number;
  position: [number, number, number];
  quaternion: Quaternion;
  baseRadius: number;
};

type CombatJuiceProps = {
  /**
   * Show the gold reward floats (kill rewards and the sell refund). Off in
   * the main menu, which has no gold display — the death burst still plays.
   */
  showRewardText?: boolean;
};

/**
 * Subscribes to combat game events and renders their juice: gold reward floats
 * (camera-facing sprites — kill rewards and the sell refund), a small burst
 * when an enemy dies or a tower is sold, and — on a BRL rocket impact — a
 * ground-blast area of effect (a fireball plus a ring that expands to the
 * projectile's blast radius). It also kicks up a small dust burst at the base
 * of each freshly placed tower, timed to land as the placement drop impacts.
 * Event payload positions are flat-field coordinates, mapped onto the planet
 * surface here.
 */
export const CombatJuice = memo(
  ({ showRewardText = true }: CombatJuiceProps) => {
    const floatingTextsRef = useRef<FloatingTextsHandle>(null);
    const [bursts, setBursts] = useState<Burst[]>([]);
    const [explosions, setExplosions] = useState<RocketExplosion[]>([]);
    const [placements, setPlacements] = useState<PlacementDust[]>([]);
    const { getNextId } = useNextId();

    // The level's statics live on the world's `IsLevel` entity now (the
    // simulation and the view read the same source).
    const { gridSize } = useLevelStatics();
    const tileSize = useGameStore((state) => state.tileSize);
    const planetRadius = getPlanetRadius(gridSize, tileSize);
    const reducedMotion = useReducedMotion();
    const t = useTranslationInCanvas();
    // The dust is the colour of the tiles (the scene land base), read once from
    // the theme so it stays in sync if the palette changes.
    const dustColor = useMemo(() => getCssColorValue(DUST_COLOR_TOKEN), []);

    useEffect(() => {
      const onEnemyKilled = (data: {
        reward: number;
        worldPosition: { x: number; y: number; z: number };
        color: string;
      }) => {
        const position = flatCombatPointToWorldPosition(
          data.worldPosition.x,
          data.worldPosition.z,
          0.15,
          planetRadius
        );
        // Zero-reward kills (splitter shrapnel) get the burst but no float,
        // so a "+$0" never clutters the path.
        if (showRewardText && data.reward > 0) {
          floatingTextsRef.current?.spawn(
            t("rewardText", { amount: data.reward }),
            [position.x, position.y + REWARD_TEXT_HEIGHT, position.z],
            getCssColorValue("scene-hp-high")
          );
        }
        setBursts((prev) => [
          ...prev.slice(-(MAX_ACTIVE_BURSTS - 1)),
          {
            id: getNextId(),
            position: [position.x, position.y, position.z],
            color: data.color,
          },
        ]);
      };

      const onTowerSold = (data: {
        sellPrice: number;
        worldPosition: { x: number; y: number; z: number };
      }) => {
        const position = flatCombatPointToWorldPosition(
          data.worldPosition.x,
          data.worldPosition.z,
          0.15,
          planetRadius
        );
        if (showRewardText && data.sellPrice > 0) {
          floatingTextsRef.current?.spawn(
            t("rewardText", { amount: data.sellPrice }),
            [position.x, position.y + REWARD_TEXT_HEIGHT, position.z],
            getCssColorValue("scene-hp-high")
          );
        }
        setBursts((prev) => [
          ...prev.slice(-(MAX_ACTIVE_BURSTS - 1)),
          {
            id: getNextId(),
            position: [position.x, position.y, position.z],
            color: getCssColorValue("scene-hp-high"),
          },
        ]);
      };

      const onEnemyDodged = (data: {
        worldPosition: { x: number; y: number; z: number };
      }) => {
        const position = flatCombatPointToWorldPosition(
          data.worldPosition.x,
          data.worldPosition.z,
          0.15,
          planetRadius
        );
        floatingTextsRef.current?.spawn(
          t("upgrade.dodgeMissed"),
          [position.x, position.y + REWARD_TEXT_HEIGHT, position.z],
          DODGE_TEXT_COLOR
        );
      };

      const onProjectileHit = (data: {
        projectileType: string;
        aoeRadius?: number;
        color?: string;
        worldPosition: { x: number; y: number; z: number };
      }) => {
        // Only the BRL rocket gets the ground-blast area of effect: a ring
        // that expands to the projectile's aoeRadius at the impact point.
        if (data.projectileType !== "rocket" || !data.aoeRadius) return;
        const position = flatCombatPointToWorldPosition(
          data.worldPosition.x,
          data.worldPosition.z,
          0.05,
          planetRadius
        );
        const normal = flatFieldToSphereSurface(
          data.worldPosition.x,
          data.worldPosition.z,
          planetRadius
        ).normal;
        setExplosions((prev) => [
          ...prev.slice(-(MAX_ACTIVE_EXPLOSIONS - 1)),
          {
            id: getNextId(),
            position: [position.x, position.y, position.z],
            quaternion: getSurfaceQuaternion(normal),
            radius: data.aoeRadius as number,
            color: data.color ?? "#ef4444",
          },
        ]);
      };

      const onTowerPlaced = (data: {
        worldPosition: { x: number; y: number; z: number };
      }) => {
        // A small dust burst at the tower's base, kicked up when the
        // placement drop impacts. The burst is delayed by the drop duration
        // so the dust lands exactly as the tower hits the ground.
        const position = flatCombatPointToWorldPosition(
          data.worldPosition.x,
          data.worldPosition.z,
          0.05,
          planetRadius
        );
        const normal = flatFieldToSphereSurface(
          data.worldPosition.x,
          data.worldPosition.z,
          planetRadius
        ).normal;
        setPlacements((prev) => [
          ...prev.slice(-(MAX_ACTIVE_PLACEMENTS - 1)),
          {
            id: getNextId(),
            position: [position.x, position.y, position.z],
            quaternion: getSurfaceQuaternion(normal),
            baseRadius: useGameStore.getState().towerBaseRadius,
          },
        ]);
      };

      gameEvents.on(GameEvent.ENEMY_KILLED, onEnemyKilled);
      gameEvents.on(GameEvent.ENEMY_DODGED, onEnemyDodged);
      gameEvents.on(GameEvent.PROJECTILE_HIT, onProjectileHit);
      gameEvents.on(GameEvent.TOWER_PLACED, onTowerPlaced);
      gameEvents.on(GameEvent.TOWER_SOLD, onTowerSold);
      return () => {
        gameEvents.off(GameEvent.ENEMY_KILLED, onEnemyKilled);
        gameEvents.off(GameEvent.ENEMY_DODGED, onEnemyDodged);
        gameEvents.off(GameEvent.PROJECTILE_HIT, onProjectileHit);
        gameEvents.off(GameEvent.TOWER_PLACED, onTowerPlaced);
        gameEvents.off(GameEvent.TOWER_SOLD, onTowerSold);
      };
    }, [planetRadius, t, showRewardText]);

    const onBurstComplete = (id: number) => {
      setBursts((prev) => prev.filter((burst) => burst.id !== id));
    };

    const onExplosionComplete = (id: number) => {
      setExplosions((prev) => prev.filter((explosion) => explosion.id !== id));
    };

    const onPlacementComplete = (id: number) => {
      setPlacements((prev) => prev.filter((placement) => placement.id !== id));
    };

    return (
      <>
        <DustBurstPrewarm />
        <FloatingTexts ref={floatingTextsRef} />
        {bursts.map((burst) => (
          <Effect
            key={burst.id}
            position={burst.position}
            color={burst.color}
            duration={reducedMotion ? BURST_DURATION * 1.5 : BURST_DURATION}
            onComplete={() => onBurstComplete(burst.id)}
          />
        ))}
        {explosions.map((explosion) => (
          <RocketExplosionFX
            key={explosion.id}
            position={explosion.position}
            quaternion={explosion.quaternion}
            radius={explosion.radius}
            color={explosion.color}
            onComplete={() => onExplosionComplete(explosion.id)}
          />
        ))}
        {placements.map((placement) => (
          <DustBurstFX
            key={placement.id}
            position={placement.position}
            quaternion={placement.quaternion}
            color={dustColor}
            baseRadius={placement.baseRadius}
            // Under reduced motion the tower lands instantly (no drop), so the
            // dust must not wait out the drop duration — it appears with the
            // impact.
            delay={reducedMotion ? 0 : DROP_DURATION}
            onComplete={() => onPlacementComplete(placement.id)}
          />
        ))}
      </>
    );
  }
);

CombatJuice.displayName = "CombatJuice";
