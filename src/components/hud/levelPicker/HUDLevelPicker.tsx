import { FC, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { Icon } from "../../ui/Icon";
import {
  PLAYABLE_LEVEL_IDS,
  type PlayableLevelId,
} from "../../../constants/playableLevels";
import {
  loadLevelConfigFile,
  type LevelConfigData,
} from "../../../core/configs/levelConfig";
import { isLevelUnlocked } from "../../../core/levelProgression";
import {
  tileSizeSelector,
  useGameStore,
} from "../../../core/stores/useGameStore";
import { UIButton } from "../../ui/buttons/UIButton";
import {
  UICard,
  UICardContent,
  UICardDescription,
  UICardHeader,
  UICardTitle,
} from "../../ui/UICard";
import { UITypography } from "../../ui/UITypography";
import { DifficultySelector } from "./DifficultySelector";
import { LevelPreviewSvg } from "./LevelPreviewSvg";
import { cn } from "../../ui/lib/twUtils";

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
        <DifficultySelector />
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

          return (
            <button
              key={id}
              type="button"
              data-testid={`level-picker-${id}`}
              disabled={!unlocked}
              aria-disabled={!unlocked}
              aria-label={unlocked ? undefined : `${title}, ${t("menu.levelLocked")}`}
              onClick={() => onSelectLevel(id, data.startingHealth)}
              className={cn(
                "text-left transition-all duration-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
                "rounded-xl",
                !unlocked && "cursor-not-allowed opacity-60 grayscale"
              )}
              style={{
                animationDelay: `${index * 70}ms`,
              }}
            >
              <UICard
                className={cn(
                  "overflow-hidden border-border/60 bg-card/90 ring-1 ring-border/40",
                  unlocked &&
                    "transition-transform duration-300 hover:ring-primary/35 hover:translate-x-0.5"
                )}
              >
                <UICardContent className="flex flex-row items-center gap-3 p-3">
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
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <UICardTitle className="flex items-center gap-2 p-0">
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
                    </UICardTitle>
                    {unlocked && description ? (
                      <UICardDescription className="p-0 line-clamp-2">
                        {description}
                      </UICardDescription>
                    ) : null}
                    {unlocked && (
                      <UICardDescription className="p-0">
                        {t("menu.waves", { count: data.waveConfigs.length })}
                      </UICardDescription>
                    )}
                  </div>
                </UICardContent>
              </UICard>
            </button>
          );
        })}
      </UICardContent>
    </UICard>
  );
};
