import { FC, useCallback, useEffect, useState } from "react";
import { useQuery, useWorld } from "koota/react";

import { createSimClock } from "../../../app/simClock";
import { SimulationClockProvider } from "../../contexts/SimulationClockContext";
import { SceneEnvironment, PlanetSurface } from "../shared/SceneEnvironment";
import { runCorrupterAuraSystem } from "../../../game/ecs/systems/corrupterAuraSystem";
import { LevelSystem } from "../../systems/LevelSystem";
import { Grid } from "../../entities/Grid";
import { Path } from "../../entities/Path";
import { COMET_FLIGHT_DURATION_S } from "../../../game/constants/cometReveal";
import { flatFieldToSphereTilePose } from "../../../game/level/planetSurfaceMapping";
import { CometStrikeFX } from "../../entities/effects/CometStrikeFX";
import { getPortalPose } from "../../entities/portalPose";
import { Portal } from "../../entities/Portal";
import { Building } from "../../entities/Building";
import { WaterBasin } from "../../entities/WaterBasin";
import { Tower } from "../../entities/Tower";
import { Enemy } from "../../entities/Enemy";
import { PlanetTileDecorations } from "../../entities/PlanetTileDecorations";
import { StaticProjectiles } from "../../entities/StaticProjectiles";
import { TestingLevelCamera } from "./TestingLevelCamera";
import {
  isLevelConfigLoadedSelector,
  useLevelStore,
} from "../../../app/stores/useLevelStore";
import { useLevelStatics } from "../../../app/hooks/useLevelStatics";
import {
  pathWidthSelector,
  tileSizeSelector,
  useGameStore,
} from "../../../app/stores/useGameStore";
import { useTileOccupancyMasks } from "../../hooks/useTileOccupancyMasks";
import { useDisabledTowerIds } from "../../../app/hooks/useDisabledTowerIds";
import { useTowerSnapshots } from "../../../app/hooks/useTowerSnapshots";
import type { LevelConfigData } from "../../../game/configs/levelConfig";
import { BurstPreview } from "./BurstPreview";
import { IsEnemy } from "../../../game/ecs/traits/enemy";

// Stable no-op keeps the memoized `Grid` from re-rendering.
const noopPlaceTower = () => undefined;

// Sample the same impact as the visual fixture on the frozen showcase clock.
const previewClock = createSimClock({ frozen: true });
const previewStart = () => -COMET_FLIGHT_DURATION_S - 0.18;

/**
 * Static 3D asset showcase. Deliberately does NOT mount `EntitiesSystem`, so no
 * movement/fire/split systems run — entities animate in place. The corrupter's
 * aura is projected onto the tower set once at load (the one exception).
 */
export const TestingLevelScene: FC = () => {
  // Level statics come from the world's `IsLevel` entity.
  const {
    buildings,
    waters,
    canyons,
    pathWaypoints,
    gridSize,
    gridOffset,
    radius,
  } = useLevelStatics();
  const towers = useTowerSnapshots();
  const tileSize = useGameStore(tileSizeSelector);
  const pathWidth = useGameStore(pathWidthSelector);
  const enemyEntities = useQuery(IsEnemy);
  const [previews, setPreviews] =
    useState<
      Pick<LevelConfigData, "burstPreviews" | "portalPreviews" | "cometPreview">
    >();
  const onLevelLoaded = useCallback((level: LevelConfigData) => {
    const { burstPreviews, portalPreviews, cometPreview } = level;
    setPreviews({ burstPreviews, portalPreviews, cometPreview });
  }, []);
  const impact = previews?.cometPreview;
  const pose =
    impact && radius > 0
      ? flatFieldToSphereTilePose(impact.x, impact.z, radius, 0.02)
      : null;
  const disabledTowerIds = useDisabledTowerIds();
  const world = useWorld();
  const isLevelConfigLoaded = useLevelStore(isLevelConfigLoadedSelector);

  // Project the corrupter's field once so in-field towers render disabled.
  useEffect(() => {
    if (!isLevelConfigLoaded) return;
    runCorrupterAuraSystem(world);
  }, [isLevelConfigLoaded, world]);

  const occupancy = useTileOccupancyMasks({
    gridSize,
    gridOffset,
    tileSize,
    pathWaypoints,
    pathWidth,
    waters,
    canyons,
  });

  return (
    <>
      <LevelSystem levelName="level_testing" onLevelLoaded={onLevelLoaded} />

      <SceneEnvironment />
      <PlanetSurface waters={waters} />
      <WaterBasin />

      <TestingLevelCamera />

      <Grid
        placeTower={noopPlaceTower}
        occupancy={occupancy}
        canyonBBox={null}
      />

      <PlanetTileDecorations occupancy={occupancy} />

      {buildings.map((building) => (
        <Building key={building.id} building={building} />
      ))}

      {/* Towers render at rest (no placement drop); in-field ones render dimmed. */}
      {towers.map((tower) => (
        <Tower
          key={tower.id}
          tower={tower}
          disabled={disabledTowerIds.has(tower.id)}
          playPlacementFX={false}
        />
      ))}

      {/* Enemies animate in place — they stay planted (no movement system). */}
      <group name="enemies">
        {enemyEntities.map((entity) => (
          <Enemy key={entity} entity={entity} />
        ))}
      </group>

      <StaticProjectiles />

      {previews?.burstPreviews?.map((preview) => (
        <BurstPreview
          key={`${preview.kind}-${preview.x}-${preview.z}`}
          preview={preview}
          radius={radius}
        />
      ))}

      <SimulationClockProvider clock={previewClock}>
        {pathWaypoints.map((_, index) => (
          <Path key={index} pathIndex={index} />
        ))}

        {previews?.portalPreviews?.map(({ tier, x, z }) => (
          <Portal
            key={tier}
            {...getPortalPose({ x, y: 0, z }, radius, -Math.PI / 2)}
            reinforcementsTier={tier}
          />
        ))}
        {pose && (
          <CometStrikeFX
            seed={42}
            position={pose.position.toArray()}
            quaternion={pose.quaternion}
            getStartedAt={previewStart}
          />
        )}
      </SimulationClockProvider>
    </>
  );
};
