import { FC } from "react";
import { useTranslation } from "react-i18next";

import {
  DIFFICULTY_IDS,
  type DifficultyId,
} from "../../../core/configs/difficultyConfig";
import {
  difficultySelector,
  setDifficultySelector,
  useSettingsStore,
} from "../../../core/stores/useSettingsStore";
import { UITypography } from "../../ui/UITypography";
import { cn } from "../../ui/lib/twUtils";

const DIFFICULTY_LABEL_KEYS = {
  easy: "menu.difficultyEasy",
  normal: "menu.difficultyNormal",
  hard: "menu.difficultyHard",
} as const satisfies Record<DifficultyId, string>;

const DIFFICULTY_DESCRIPTION_KEYS = {
  easy: "menu.difficultyEasyDescription",
  normal: "menu.difficultyNormalDescription",
  hard: "menu.difficultyHardDescription",
} as const satisfies Record<DifficultyId, string>;

/**
 * The three-way difficulty segmented control above the sector list: each tier
 * shows its label, and the selected tier's one-line description sits below.
 * The choice is global (the settings store), not per-level.
 */
export const DifficultySelector: FC = () => {
  const { t } = useTranslation();
  const difficulty = useSettingsStore(difficultySelector);
  const setDifficulty = useSettingsStore(setDifficultySelector);

  return (
    <div className="flex flex-col gap-2" data-testid="difficulty-selector">
      <UITypography variant="small" className="text-muted-foreground">
        {t("menu.difficulty")}
      </UITypography>
      <div
        role="group"
        aria-label={t("menu.difficulty")}
        className="flex gap-1 rounded-md bg-muted/40 p-1"
      >
        {DIFFICULTY_IDS.map((id) => {
          const active = id === difficulty;
          return (
            <button
              key={id}
              type="button"
              data-testid={`difficulty-option-${id}`}
              aria-pressed={active}
              onClick={() => setDifficulty(id)}
              className={cn(
                "flex-1 rounded px-2 py-1 text-xs font-medium uppercase tracking-wider transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/60",
                active
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted"
              )}
            >
              {t(DIFFICULTY_LABEL_KEYS[id])}
            </button>
          );
        })}
      </div>
      <UITypography variant="small" className="text-muted-foreground">
        {t(DIFFICULTY_DESCRIPTION_KEYS[difficulty])}
      </UITypography>
    </div>
  );
};