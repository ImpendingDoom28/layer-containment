import { useMemo } from "react";
import { AudioListenerSync } from "@webgamedevkit/audio-engine/r3f";

import { Bridge } from "../../entities/Bridge";
import { CanyonBasin } from "../../entities/CanyonBasin";
import { CanyonBoulders } from "../../entities/CanyonBoulders";
import { WaterBasin } from "../../entities/WaterBasin";
import { Grid } from "../../entities/Grid";
import { PlanetTileDecorations } from "../../entities/PlanetTileDecorations";
import { PlacementDenialRipple } from "../../entities/PlacementDenialRipple";
import { PlacementHighlightOverlay } from "../../entities/PlacementHighlightOverlay";
import { RelayBuffPreviewOverlay } from "../../entities/RelayBuffPreviewOverlay";
import { Path } from "../../entities/Path";
import { GameCamera } from "./GameCamera";
import type { GameStatus, TowerType } from "../../../core/types/game";
import { EntitiesSystem } from "../../systems/EntitiesSystem";
import { CombatJuice } from "../../entities/effects/CombatJuice";
import { CometStrike } from "../../entities/effects/CometStrike";
import { FocusDim } from "../../entities/effects/FocusDim";
import { PlanetVeins } from "../../entities/effects/PlanetVeins";
import { PlanetAtmosphere } from "../../entities/effects/PlanetAtmosphere";
import { PlanetClouds } from "../../entities/effects/PlanetClouds";
import { useLevelStatics } from "../../../core/hooks/useLevelStatics";
import {
  pathWidthSelector,
  pathYOffsetSelector,
  tileSizeSelector,
  useGameStore,
} from "../../../core/stores/useGameStore";
import { useTileOccupancyMasks } from "../../../core/hooks/utils/useTileOccupancyMasks";
import {
  BRIDGE_ELEVATION,
  getCanyonWorldBBox,
  getBridgeTiles,
} from "../../../utils/canyonBridges";
import { Ground } from "../shared/Ground";
import { Light } from "../shared/Light";
import { Skybox } from "../shared/Skybox";

type GameSceneProps = {
  placeTower: (gridX: number, gridZ: number, towerType: TowerType) => void;
  shouldStopCamera: boolean;
  gameStatus: GameStatus;
  onSellTower: (towerId: number) => void;
};

export const GameScene: React.FC<GameSceneProps> = ({
  placeTower,
  shouldStopCamera,
  gameStatus,
  onSellTower,
}) => {
  // The level's statics live on the world's `IsLevel` entity.
  const { gridSize, gridOffset, pathWaypoints, waters, canyons } =
    useLevelStatics();
  const tileSize = useGameStore(tileSizeSelector);
  const pathWidth = useGameStore(pathWidthSelector);
  const pathYOffset = useGameStore(pathYOffsetSelector);

  const occupancy = useTileOccupancyMasks({
    gridSize,
    gridOffset,
    tileSize,
    pathWaypoints,
    pathWidth,
    waters,
    canyons,
  });

  // Drives the basin, the tiles' floor position, and the bridge piers.
  const canyonBBox = useMemo(
    () =>
      canyons.length === 0
        ? null
        : getCanyonWorldBBox(canyons, gridSize, tileSize),
    [canyons, gridSize, tileSize]
  );

  // Memoized so unrelated re-renders reuse the arrays and the `Bridge` memo holds.
  const bridgeTilesByPath = useMemo(
    () =>
      canyons.length === 0 && waters.length === 0
        ? []
        : pathWaypoints.map((path) =>
            getBridgeTiles(path, canyons, waters, gridSize, tileSize)
          ),
    [pathWaypoints, canyons, waters, gridSize, tileSize]
  );

  return (
    <>
      <Skybox />
      <Light />
      <Ground waters={waters} />
      {/* Purely view-side; mounted here and in the menu + showcase. */}
      <PlanetVeins />
      {/* The atmosphere shell: the scene's green horizon aura, attached to the
          planet instead of the camera — clear air in front, haze toward the
          horizon (see PlanetAtmosphere). */}
      <PlanetAtmosphere />
      {/* The cloud layer: a drifting noise shell just above the surface whose
          depth pass drops the clouds' shadows onto the board (see
          PlanetClouds). */}
      <PlanetClouds />
      <CanyonBasin />
      {/* The ground sphere is cut at each pool's cap and the bowl fills the hole. */}
      <WaterBasin />

      <GameCamera
        movementSpeed={10}
        shouldStopCamera={shouldStopCamera}
        paused={gameStatus === "paused"}
      />

      <AudioListenerSync />

      {pathWaypoints.map((_, index) => (
        <Path key={index} pathIndex={index} />
      ))}

      <Grid placeTower={placeTower} occupancy={occupancy} canyonBBox={canyonBBox} />

      <CanyonBoulders
        canyons={canyons}
        gridSize={gridSize}
        tileSize={tileSize}
        canyonBBox={canyonBBox}
      />

      {/* The deck itself is the elevated path strip rendered by `Path`. */}
      {bridgeTilesByPath.map((bridgeTiles, index) =>
        bridgeTiles.length === 0 ? null : (
          <Bridge
            key={`bridge-${index}`}
            tiles={bridgeTiles}
            deckHeight={BRIDGE_ELEVATION}
            pathYOffset={pathYOffset}
            pathWidth={pathWidth}
            tileSize={tileSize}
            gridSize={gridSize}
            canyonBBox={canyonBBox}
          />
        )
      )}

      <PlanetTileDecorations occupancy={occupancy} />

      <PlacementHighlightOverlay />

      <PlacementDenialRipple />

      <RelayBuffPreviewOverlay />

      <EntitiesSystem onSellTower={onSellTower} />

      <CombatJuice />

      {/* Purely view-side; self-gates on the world's selection. */}
      <FocusDim />

      {/* Arms the portals' reveal, so they stay hidden while the comet flies. */}
      <CometStrike />
    </>
  );
};
