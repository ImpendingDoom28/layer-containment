import {
  FC,
  MouseEvent as ReactMouseEvent,
  useMemo,
  type ReactNode,
} from "react";
import type { ThreeEvent } from "@react-three/fiber";
import { Quaternion, Vector3 } from "three";
import { useActions } from "koota/react";

import { towerActions } from "../../core/ecs/actions/towerActions";
import { getEffectiveTowerCombatStats } from "../../core/relayBuffs";
import { useSelectedTower } from "../../core/hooks/useSelectedTower";
import { useTowerSnapshots } from "../../core/hooks/useTowerSnapshots";
import type { TowerTargeting } from "../../core/types/game";
import { useTranslationInCanvas } from "../../core/i18n/useTranslationInCanvas";
import { getTowerSellPrice } from "../../core/utils/towerSellPrice";
import {
  towerBaseRadiusSelector,
  towerHeightSelector,
  towerSellPriceMultiplierSelector,
  tileSizeSelector,
  towerTypesSelector,
  useGameStore,
} from "../../core/stores/useGameStore";
import { useLevelStatics } from "../../core/hooks/useLevelStatics";
import {
  flatFieldToSphereSurface,
  getPlanetRadius,
  getSurfaceQuaternion,
} from "../../utils/planetSurfaceMapping";
import { TARGETING_STRATEGIES } from "../../utils/towerTargeting";
import { UIHoldButton } from "../ui/buttons/UIHoldButton";
import { UICarouselSelect } from "../ui/UICarouselSelect";
import {
  UICard,
  UICardContent,
  UICardFooter,
  UICardHeader,
} from "../ui/UICard";
import { UITable, UITableCell, UITableRow } from "../ui/UITable";
import { UITypography } from "../ui/UITypography";
import { GUIWrapper } from "./GUIWrapper";

type GUITowerInfoPanelProps = {
  onSell: () => void;
};

/** A stat-table row; `plain` renders the value as-is (a component) instead of wrapping it. */
type TowerInfoRow = {
  label: string;
  value: ReactNode;
  plain?: boolean;
};

export const GUITowerInfoPanel: FC<GUITowerInfoPanelProps> = ({ onSell }) => {
  const t = useTranslationInCanvas();
  const towerSellPriceMultiplier = useGameStore(
    towerSellPriceMultiplierSelector
  );
  const towerTypes = useGameStore(towerTypesSelector);
  const towers = useTowerSnapshots();
  const { updateTowerTargeting } = useActions(towerActions);
  const towerHeight = useGameStore(towerHeightSelector);
  const towerBaseRadius = useGameStore(towerBaseRadiusSelector);
  const tileSize = useGameStore(tileSizeSelector);
  // The level's statics live on the world's `IsLevel` entity now (the
  // simulation and the view read the same source).
  const { gridSize } = useLevelStatics();

  // The selection is the `IsSelectedTower` tag in the world; the snapshot
  // re-derives when the tag or the `TowerTargeting` trait changes, so the
  // panel is always live (no stored `Tower` copy to keep in sync).
  const selectedTower = useSelectedTower();
  const tower = selectedTower;

  const sellPrice = tower
    ? getTowerSellPrice(tower, towerSellPriceMultiplier)
    : 0;

  // Non-attacking towers (the relay) never pick a target, so the selector is
  // omitted to match the almanac.
  const showTargeting = (tower?.damage ?? 0) > 0;

  const stats = useMemo<TowerInfoRow[]>(() => {
    if (!tower) return [];
    if (tower.type === "relay") {
      const tpl = towerTypes?.relay;
      const damagePct = (tpl?.relayNeighborDamageBonusFraction ?? 0) * 100;
      const rangePct = (tpl?.relayNeighborRangeBonusFraction ?? 0) * 100;
      return [
        { label: t("towerInfo.role"), value: t("towerInfo.support") },
        {
          label: t("towerInfo.neighborBuff"),
          value: t("towerInfo.neighborBuffValue", {
            damage: damagePct.toFixed(0),
            range: rangePct.toFixed(0),
          }),
        },
        { label: t("towerInfo.adjacency"), value: t("towerInfo.fourNeighbor") },
      ];
    }

    const effective = towerTypes
      ? getEffectiveTowerCombatStats(tower, towers, towerTypes)
      : { damage: tower.damage, range: tower.range };

    return [
      { label: t("towerInfo.damage"), value: effective.damage.toFixed(1) },
      { label: t("towerInfo.range"), value: effective.range.toFixed(1) },
      {
        label: t("towerInfo.fireRate"),
        value: `${tower.fireRate.toFixed(1)}s`,
      },
      ...(showTargeting
        ? [
            {
              label: t("almanac.tower.targeting.label"),
              value: (
                <UICarouselSelect<TowerTargeting>
                  options={TARGETING_STRATEGIES.map((strategy) => ({
                    value: strategy,
                    label: t(`almanac.tower.targeting.${strategy}`),
                  }))}
                  value={tower.targeting}
                  // The `TowerTargeting` trait is the only write target for
                  // the combat system; `useSelectedTower` re-derives the
                  // snapshot on the trait change, so the panel updates itself.
                  onSelect={(targeting) => updateTowerTargeting(tower.id, targeting)}
                  label={t("almanac.tower.targeting.label")}
                  className="w-full"
                />
              ),
              plain: true,
            },
          ]
        : []),
    ];
  }, [
    tower,
    towerTypes,
    towers,
    t,
    updateTowerTargeting,
    showTargeting,
  ]);

  const footing = useMemo(() => {
    if (!tower) {
      return {
        position: new Vector3(),
        quaternion: new Quaternion(),
      };
    }
    const { surfacePoint, normal } = flatFieldToSphereSurface(
      tower.x,
      tower.z,
      getPlanetRadius(gridSize, tileSize)
    );
    return {
      position: surfacePoint,
      quaternion: getSurfaceQuaternion(normal),
    };
  }, [tower, gridSize, tileSize]);

  // Mirrors the Tower entity's geometry: base (0.3H) + body (0.7H) + top.
  // The body is a fixed towerHeight; topScale only scales the top, so keep
  // the body contribution unscaled to match Tower.tsx.
  const towerTopY = useMemo(() => {
    if (!tower) return 0;
    const topScale = tower.topScale ?? 1;
    switch (tower.topShape ?? "cone") {
      case "cone":
        return towerHeight + towerHeight * 0.3 * topScale;
      case "sphere":
        return towerHeight + towerBaseRadius * 0.8 * topScale;
      case "cylinder":
        return towerHeight + towerHeight * 0.2 * topScale;
      case "coil":
        return towerHeight + towerHeight * 0.25 * topScale;
      default:
        return towerHeight + towerHeight * 0.1 * topScale;
    }
  }, [tower, towerHeight, towerBaseRadius]);

  // After all hooks: with no selected tower there is nothing to show.
  if (!tower) return null;

  const onStopPropagation = (
    event:
      | ThreeEvent<MouseEvent>
      | ThreeEvent<PointerEvent>
      | ReactMouseEvent<HTMLDivElement | HTMLButtonElement>
  ) => {
    event.stopPropagation();
  };

  return (
    <group
      position={footing.position}
      quaternion={footing.quaternion}
      onClick={onStopPropagation}
      onPointerDown={onStopPropagation}
    >
      <GUIWrapper position={[0, towerTopY + 0.15, 0]} distanceFactor={11}>
        {/* drei centers this element on the anchor point; shifting it up by
            half its height puts its bottom edge there, so the panel floats
            above the tower instead of covering it. */}
        <div
          className="pointer-events-auto w-64"
          style={{ transform: "translateY(-50%)" }}
          onPointerDown={onStopPropagation}
        >
          <UICard
            size="sm"
            className="border border-border/80 bg-card/95 shadow-panel backdrop-blur-sm"
          >
            <UICardHeader className="border-b border-border/70">
              <UITypography variant="medium" className="font-semibold">
                {t(`towers.${tower.type}.name`)}
              </UITypography>
            </UICardHeader>

            <UICardContent>
              <UITable>
                {stats.map((stat) => (
                  <UITableRow
                    key={stat.label}
                    className="border-border/50 last:border-b-0"
                  >
                    <UITableCell
                      align="left"
                      variant="verySmall"
                      className="text-muted-foreground"
                    >
                      {stat.label}
                    </UITableCell>
                    <UITableCell
                      align="right"
                      variant="small"
                      className="font-semibold px-0"
                      plain={stat.plain ?? false}
                    >
                      {stat.value}
                    </UITableCell>
                  </UITableRow>
                ))}
              </UITable>
            </UICardContent>

            <UICardFooter className="p-0 border-border/70">
              <UIHoldButton
                onConfirm={onSell}
                label={t("towerInfo.sell", { price: sellPrice })}
                holdingLabel={t("towerInfo.selling")}
                variant="destructive"
                size="sm"
                className="w-full h-8 border-0"
              />
            </UICardFooter>
          </UICard>
        </div>
      </GUIWrapper>
    </group>
  );
};
