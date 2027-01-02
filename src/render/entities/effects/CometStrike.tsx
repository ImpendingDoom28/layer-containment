import { FC, useCallback, useEffect, useRef, useState } from "react";
import type { Object3D, Quaternion } from "three";
import { useWorld } from "koota/react";

import { useGameStore } from "../../../app/stores/useGameStore";
import { getLevel } from "../../../game/ecs/selectors/level";
import { CometReveal, IsLevel } from "../../../game/ecs/traits/level";
import {
  flatFieldToSphereSurface,
  getPlanetRadius,
  getSurfaceQuaternion,
} from "../../../game/level/planetSurfaceMapping";
import { gameEvents } from "../../../shared/eventEmitter";
import { GameEvent } from "../../../game/types/enums/events";
import { useNextId } from "../../../app/hooks/useNextId";
import { ROAD_CONTACT } from "../portalPose";
import { CometStrikeFX } from "./CometStrikeFX";

type LevelEnteredData = {
  run: number;
  portalPositions: { x: number; z: number }[];
};

// Re-entering a run mid-flight must resume the same trajectory and debris.
// A page-local salt keeps new visits varied without touching gameplay RNG.
const skySeed = Math.floor(Math.random() * 0x100000000);

type Strike = {
  seed: number;
  id: number;
  position: [number, number, number];
  quaternion: Quaternion;
  run: number;
  // The flat-field position the strike maps to (the camera punch aims at it).
  flat: { x: number; z: number };
};

// Strikes and camera feedback observe the session reveal. Neither controls waves.
type CometStrikeProps = {
  descendingComets?: Map<Object3D, number>;
};

export const CometStrike: FC<CometStrikeProps> = ({ descendingComets }) => {
  const { getNextId } = useNextId();
  const world = useWorld();
  const [strikes, setStrikes] = useState<Strike[]>([]);
  // Simultaneous strikes share one camera punch.
  const punchEmittedRef = useRef(false);

  const finishStrike = useCallback((id: number) => {
    setStrikes((prev) => prev.filter((strike) => strike.id !== id));
  }, []);

  const revealOnImpact = useCallback(
    ({ flat, run }: Strike) => {
      if (punchEmittedRef.current || getLevel(world)?.run !== run) return;
      punchEmittedRef.current = true;
      gameEvents.emit(GameEvent.COMET_IMPACT, { worldPosition: flat });
    },
    [world]
  );

  const playStrikes = useCallback(
    (run: number, flats: { x: number; z: number }[]) => {
      // The level's statics live on the world's `IsLevel` entity.
      const level = getLevel(world);
      const gridSize = level?.gridSize ?? 0;
      const { tileSize, pathYOffset } = useGameStore.getState();
      if (flats.length === 0 || gridSize <= 0 || tileSize <= 0) return;
      const radius = getPlanetRadius(gridSize, tileSize);

      if (level?.run !== run) return;
      punchEmittedRef.current = false;

      setStrikes(
        flats.map((flat, index) => {
          const { surfacePoint, normal } = flatFieldToSphereSurface(
            flat.x,
            flat.z,
            radius
          );
          const road = (level.pathWaypoints[index]?.[0]?.y ?? 0) + pathYOffset;
          const impact = surfacePoint.addScaledVector(
            normal,
            road + ROAD_CONTACT
          );
          const quaternion = getSurfaceQuaternion(normal);
          return {
            id: getNextId(),
            seed: (skySeed + run * 65536 + index) >>> 0,
            position: [impact.x, impact.y, impact.z] as [
              number,
              number,
              number,
            ],
            quaternion,
            run,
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
          seed={strike.seed}
          descendingComets={descendingComets}
          position={strike.position}
          quaternion={strike.quaternion}
          onImpact={() => revealOnImpact(strike)}
          getStartedAt={() => {
            const reveal = world.queryFirst(IsLevel)?.get(CometReveal);
            return reveal?.run === strike.run ? reveal.startedAt : undefined;
          }}
          onComplete={() => finishStrike(strike.id)}
        />
      ))}
    </>
  );
};

CometStrike.displayName = "CometStrike";
