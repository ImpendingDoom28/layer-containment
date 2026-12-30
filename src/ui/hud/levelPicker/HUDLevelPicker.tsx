import { type FC, type ReactNode, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { Icon } from "../../kit/Icon";
import {
  PLAYABLE_LEVEL_IDS,
  type PlayableLevelId,
} from "../../../game/configs/playableLevels";
import {
  loadLevelConfigFile,
  type LevelConfigData,
} from "../../../game/configs/levelConfig";
import { isLevelUnlocked } from "../../../app/persistence/levelProgression";
import {
  tileSizeSelector,
  useGameStore,
} from "../../../app/stores/useGameStore";
import { UIButton } from "../../kit/buttons/UIButton";
import {
  UICard,
  UICardContent,
  UICardDescription,
  UICardHeader,
  UICardTitle,
} from "../../kit/UICard";
import { UICardButton } from "../../kit/UICardButton";
import { UITypography } from "../../kit/UITypography";
import { LevelPreviewSvg } from "./LevelPreviewSvg";

type LevelPickerEntry = {
  id: PlayableLevelId;
  data: LevelConfigData;
};

type HUDLevelPickerProps = {
  onBack: () => void;
  onSelectLevel: (level: PlayableLevelId, startingHealth: number) => void;
};

export const HUDLevelPicker: FC<HUDLevelPickerProps> = ({
  onBack,
  onSelectLevel,
}) => {
  const { t } = useTranslation();
  const tileSize = useGameStore(tileSizeSelector);
  const [entries, setEntries] = useState<LevelPickerEntry[] | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const loaded = await Promise.all(
          PLAYABLE_LEVEL_IDS.map(async (id) => ({
            id,
            data: await loadLevelConfigFile(id),
          }))
        );
        if (!cancelled) {
          setEntries(loaded);
          setErrorMessage(null);
        }
      } catch (e) {
        if (!cancelled) {
          const errorMessage =
            e instanceof Error ? e.message : t("menu.failedToLoadLevels");
          console.error(errorMessage);
          setErrorMessage(errorMessage);
          setEntries(null);
        }
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <UICard className="h-full w-full bg-transparent">
      <UICardHeader>
        <UICardTitle>
          <UIButton onClick={onBack} variant="ghost" size="icon">
            <Icon name="ArrowLeft" />
          </UIButton>
          <UITypography variant="h4">{t("menu.deploy")}</UITypography>
        </UICardTitle>
        <UICardDescription>{t("menu.deployDescription")}</UICardDescription>
      </UICardHeader>
      <UICardContent className="min-h-0 flex-1 flex flex-col gap-4 overflow-y-auto">
        {errorMessage && (
          <UITypography variant="small" className="text-destructive">
            {errorMessage}
          </UITypography>
        )}
        {!entries && !errorMessage && (
          <UITypography variant="body" className="text-muted-foreground">
            {t("menu.loadingSectors")}
          </UITypography>
        )}
        {entries?.map(({ id, data }, index) => {
          const title = data.label.trim() || data.name.trim() || id;
          const description = data.description.trim();
          const unlocked = isLevelUnlocked(index);

          const descriptions: ReactNode[] = [];
          if (unlocked && description) {
            descriptions.push(
              <span className="line-clamp-2">{description}</span>
            );
          }
          if (unlocked) {
            descriptions.push(
              t("menu.waves", { count: data.waveConfigs.length })
            );
          }

          return (
            <UICardButton
              key={id}
              testId={`level-picker-${id}`}
              disabled={!unlocked}
              disabledLabel={`${title}, ${t("menu.levelLocked")}`}
              animationDelayMs={index * 70}
              onClick={() => onSelectLevel(id, data.startingHealth)}
              icon={
                <div className="relative size-[4.5rem] shrink-0 overflow-hidden rounded-md bg-muted/20 ring-1 ring-border/30">
                  <LevelPreviewSvg
                    pathWaypoints={data.pathWaypoints}
                    buildings={data.buildings}
                    gridSize={data.gridSize}
                    tileSize={tileSize}
                    className={unlocked ? "opacity-95" : "opacity-40"}
                  />
                  {!unlocked && (
                    <div className="absolute inset-0 flex items-center justify-center">
                      <Icon name="Lock" color="muted" size={24} />
                    </div>
                  )}
                </div>
              }
              title={
                <>
                  <Icon
                    name={unlocked ? "Radio" : "Lock"}
                    color={unlocked ? "primary" : "muted"}
                    size={16}
                    className="shrink-0"
                  />
                  <UITypography
                    variant="medium"
                    className="tracking-wide truncate"
                  >
                    {title}
                  </UITypography>
                </>
              }
              descriptions={descriptions}
            >
            </UICardButton>
          );
        })}
      </UICardContent>
    </UICard>
  );
};
