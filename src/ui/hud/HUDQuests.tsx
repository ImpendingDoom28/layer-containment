import { FC } from "react";
import { useTranslation } from "react-i18next";

import { UICheckbox } from "../kit/UICheckbox";
import { UITypography } from "../kit/UITypography";
import { getQuestsProgress } from "../../game/quests/evaluateQuests";
import { useQuests } from "../../app/hooks/useQuests";
import type { EnemyType } from "../../game/types/game";
import type {
  QuestConfig,
  QuestCounters,
  QuestProgress,
} from "../../game/types/quests";

type QuestRowProps = {
  quest: QuestConfig;
  progress: QuestProgress;
  /** Side quests are de-emphasised (muted, neutral check). */
  additional: boolean;
};

const QuestRow: FC<QuestRowProps> = ({ quest, progress, additional }) => {
  const { t } = useTranslation();
  // The type's i18n name is interpolated here, so the quest JSON stays portable.
  const killsByType = quest.counters.killsByType;
  const typeEntry = Object.entries(killsByType ?? {})[0] as
    [EnemyType, number] | undefined;
  // Data-driven key/params: a permissive call keeps literal keys type-checked.
  const tFree = t as unknown as (
    key: string,
    params?: Record<string, string | number>
  ) => string;
  const label =
    typeEntry !== undefined
      ? t("quests.defeatType", {
          type: t(`enemies.${typeEntry[0]}.name`),
          count: typeEntry[1],
        })
      : tFree(quest.labelKey, quest.labelParams);

  const failed = progress.failed;
  const complete = progress.complete;
  // Appended to the accessible name so assistive tech can tell the states apart.
  const stateKey = failed
    ? "quests.stateFailed"
    : complete
      ? "quests.stateComplete"
      : "quests.stateOpen";
  const accessibleLabel = `${label} — ${t(stateKey)}`;

  return (
    <div
      data-testid={`quest-row-${quest.id}`}
      data-state={failed ? "failed" : complete ? "complete" : "open"}
      className={`flex items-center gap-2 ${additional ? "opacity-60" : ""}`}
    >
      <UICheckbox
        checked={complete}
        failed={failed}
        disabled
        aria-label={accessibleLabel}
        className="border-white/40"
      />
      <UITypography
        variant="body"
        className={`min-w-0 flex-1 ${
          failed
            ? "text-destructive"
            : complete
              ? "text-muted-foreground line-through"
              : additional
                ? "text-muted-foreground"
                : ""
        }`}
      >
        {label}
      </UITypography>
      <UITypography
        variant="small"
        whiteSpace="nowrap"
        className={`${
          failed ? "text-destructive" : ""
        } ${additional ? "text-muted-foreground" : ""}`}
      >
        {progress.current}/{progress.target}
      </UITypography>
    </div>
  );
};

const FALLBACK_PROGRESS: QuestProgress = {
  current: 0,
  target: 0,
  complete: false,
  failed: false,
};

type QuestListProps = {
  quests: QuestConfig[];
  counters: QuestCounters;
};

/**
 * Main quests first, then bonus quests de-emphasised. Shared by the in-game
 * card and the game-over modal so the rows read identically in both.
 */
export const QuestList: FC<QuestListProps> = ({ quests, counters }) => {
  const { t } = useTranslation();
  if (quests.length === 0) {
    return null;
  }

  const progress = getQuestsProgress(quests, counters);
  const mainQuests = quests.filter((quest) => !quest.additional);
  const additionalQuests = quests.filter((quest) => quest.additional);

  return (
    <div data-testid="quests-list" className="w-full">
      <div data-testid="quests-main" className="flex flex-col gap-1.5">
        <UITypography
          variant="small"
          className="tracking-wider text-muted-foreground"
        >
          {t("quests.objectives")}
        </UITypography>
        <div className="h-px w-full bg-white/20" />
        {mainQuests.map((quest) => (
          <QuestRow
            key={quest.id}
            quest={quest}
            progress={progress.get(quest.id) ?? FALLBACK_PROGRESS}
            additional={false}
          />
        ))}
      </div>

      {additionalQuests.length > 0 && (
        <div
          data-testid="quests-additional"
          className="mt-4 flex flex-col gap-1.5"
        >
          <UITypography
            variant="small"
            className="tracking-wider text-muted-foreground/80"
          >
            {t("quests.bonus")}
          </UITypography>
          <div className="h-px w-full bg-white/20" />
          {additionalQuests.map((quest) => (
            <QuestRow
              key={quest.id}
              quest={quest}
              progress={progress.get(quest.id) ?? FALLBACK_PROGRESS}
              additional
            />
          ))}
        </div>
      )}
    </div>
  );
};

/**
 * Reads quest configs from the level entity and live counters from the world.
 */
export const HUDQuests: FC = () => {
  const { quests, counters } = useQuests();
  if (quests.length === 0) {
    return null;
  }
  return (
    <div data-testid="quests-card" className="w-80">
      <QuestList quests={quests} counters={counters} />
    </div>
  );
};
