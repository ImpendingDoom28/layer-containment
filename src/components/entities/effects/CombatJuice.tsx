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
// The BRL's 4s cadence caps real overlap; the cap only covers same-frame landings.
const MAX_ACTIVE_EXPLOSIONS = 6;
// Real-world placement overlap is a handful; the cap covers the edge case.
const MAX_ACTIVE_PLACEMENTS = 8;
const REWARD_TEXT_HEIGHT = 0.45;
// Matches the missing-out upgrade indicator color.
const DODGE_TEXT_COLOR = "#38bdf8";
// The dust uses the land colour so it reads as ground being kicked up.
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
  /** Off in the main menu (no gold display); the death burst still plays. */
  showRewardText?: boolean;
};

/**
 * Combat juice on game events: reward floats, death bursts, BRL ground blasts,
 * and placement dust timed to the drop impact. Event payload positions are
 * flat-field coordinates, mapped onto the planet surface here.
 */
export const CombatJuice = memo(
  ({ showRewardText = true }: CombatJuiceProps) => {
    const floatingTextsRef = useRef<FloatingTextsHandle>(null);
    const [bursts, setBursts] = useState<Burst[]>([]);
    const [explosions, setExplosions] = useState<RocketExplosion[]>([]);
    const [placements, setPlacements] = useState<PlacementDust[]>([]);
    const { getNextId } = useNextId();

    // Level statics live on the world's `IsLevel` entity.
    const { gridSize } = useLevelStatics();
    const tileSize = useGameStore((state) => state.tileSize);
    const planetRadius = getPlanetRadius(gridSize, tileSize);
    const reducedMotion = useReducedMotion();
    const t = useTranslationInCanvas();
    // Read once from the theme so it stays in sync if the palette changes.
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
        // Zero-reward kills (splitter shrapnel) get the burst but no float.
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
        // Only the BRL rocket gets the ground-blast area of effect.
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
        // Delayed by the drop duration so the dust lands as the tower hits ground.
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
            // Under reduced motion there is no drop, so no delay.
            delay={reducedMotion ? 0 : DROP_DURATION}
            onComplete={() => onPlacementComplete(placement.id)}
          />
        ))}
      </>
    );
  }
);

CombatJuice.displayName = "CombatJuice";
