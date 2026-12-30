import { FC, useCallback, useEffect, useRef, useState } from "react";
import { Quaternion } from "three";
import { useWorld } from "koota/react";

import { useGameStore } from "../../../core/stores/useGameStore";
import { getLevel } from "../../../core/ecs/selectors/level";
import { CometReveal, IsLevel } from "../../../core/ecs/traits/level";
import {
  flatFieldToSphereSurface,
  getPlanetRadius,
  getSurfaceQuaternion,
} from "../../../utils/planetSurfaceMapping";
import { gameEvents } from "../../../utils/eventEmitter";
import { GameEvent } from "../../../core/types/enums/events";
import { useNextId } from "../../../core/hooks/utils/useNextId";
import { CometStrikeFX } from "./CometStrikeFX";

type LevelEnteredData = {
  run: number;
  portalPositions: { x: number; z: number }[];
};

type Strike = {
  id: number;
  position: [number, number, number];
  quaternion: { x: number; y: number; z: number; w: number };
  // The flat-field position the strike maps to (the camera punch aims at it).
  flat: { x: number; z: number };
};

// Strikes and camera feedback observe the session reveal. Neither controls waves.
export const CometStrike: FC = () => {
  const { getNextId } = useNextId();
  const world = useWorld();
  const [strikes, setStrikes] = useState<Strike[]>([]);
  // The first strike to land flips the reveal and aims the punch at its impact.
  const punchEmittedRef = useRef(false);

  const finishStrike = useCallback((id: number) => {
    setStrikes((prev) => prev.filter((strike) => strike.id !== id));
  }, []);

  const revealOnImpact = useCallback((flat: Strike["flat"]) => {
    if (punchEmittedRef.current) return;
    punchEmittedRef.current = true;
    gameEvents.emit(GameEvent.COMET_IMPACT, { worldPosition: flat });
  }, []);

  const playStrikes = useCallback(
    (run: number, flats: { x: number; z: number }[]) => {
      // The level's statics live on the world's `IsLevel` entity.
      const level = getLevel(world);
      const gridSize = level?.gridSize ?? 0;
      const { tileSize } = useGameStore.getState();
      if (flats.length === 0 || gridSize <= 0 || tileSize <= 0) return;
      const radius = getPlanetRadius(gridSize, tileSize);

      if (level?.run !== run) return;
      punchEmittedRef.current = false;

      setStrikes(
        flats.map((flat) => {
          const { surfacePoint, normal } = flatFieldToSphereSurface(
            flat.x,
            flat.z,
            radius
          );
          const impact = surfacePoint.clone().addScaledVector(normal, 0.05);
          const quaternion = getSurfaceQuaternion(normal);
          return {
            id: getNextId(),
            position: [impact.x, impact.y, impact.z] as [
              number,
              number,
              number,
            ],
            quaternion: {
              x: quaternion.x,
              y: quaternion.y,
              z: quaternion.z,
              w: quaternion.w,
            },
            flat,
          };
        })
      );
    },
    [getNextId, world]
  );

  useEffect(() => {
    const onLevelEntered = (data: LevelEnteredData) => {
      playStrikes(data.run, data.portalPositions ?? []);
    };

    const unsubscribe = gameEvents.on<LevelEnteredData>(
      GameEvent.LEVEL_ENTERED,
      onLevelEntered
    );
    return () => {
      unsubscribe();
    };
  }, [playStrikes]);

  // `LEVEL_ENTERED` can fire before this scene mounts (or be received by the scene
  // being replaced), so re-arm on mount unless the current run's strike already
  // landed. The `gridSize` guard covers the menu → game transition.
  useEffect(() => {
    const level = getLevel(world);
    const gridSize = level?.gridSize ?? 0;
    const pathWaypoints = level?.pathWaypoints ?? [];
    const levelRun = level?.run ?? 0;
    const levelEntity = world.queryFirst(IsLevel);
    const cometReveal = levelEntity?.get(CometReveal) ?? null;
    const currentRunDone =
      cometReveal !== null &&
      cometReveal.run === levelRun &&
      cometReveal.phase === "revealed";
    if (gridSize <= 0 || currentRunDone) {
      return;
    }
    playStrikes(
      levelRun,
      pathWaypoints
        .filter((path) => path.length > 0)
        .map((path) => ({ x: path[0].x, z: path[0].z }))
    );
  }, [playStrikes, world]);

  if (strikes.length === 0) return null;
  return (
    <>
      {strikes.map((strike) => (
        <CometStrikeFX
          key={strike.id}
          position={strike.position}
          quaternion={
            new Quaternion(
              strike.quaternion.x,
              strike.quaternion.y,
              strike.quaternion.z,
              strike.quaternion.w
            )
          }
          onImpact={() => revealOnImpact(strike.flat)}
          getStartedAt={() => world.queryFirst(IsLevel)?.get(CometReveal)?.startedAt}
          onComplete={() => finishStrike(strike.id)}
        />
      ))}
    </>
  );
};

CometStrike.displayName = "CometStrike";
