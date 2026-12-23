import { FC } from "react";
import { useTranslation } from "react-i18next";

import { Icon } from "../../ui/Icon";
import { UIButton } from "../../ui/buttons/UIButton";
import {
  UICard,
  UICardContent,
  UICardDescription,
  UICardHeader,
  UICardTitle,
} from "../../ui/UICard";
import { UITypography } from "../../ui/UITypography";
import {
  DIFFICULTY_IDS,
  type DifficultyId,
} from "../../../core/configs/difficultyConfig";
import {
  saveDifficultySelector,
  setSaveDifficultySelector,
  useSaveStore,
} from "../../../core/stores/useSaveStore";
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

type HUDDifficultyScreenProps = {
  onBack: () => void;
  onContinue: () => void;
};

/**
 * The dedicated difficulty selection screen shown between the main menu and
 * the level picker: pick a tier, then continue into the sector list. The
 * choice is global (the save file) and persists across sessions.
 */
export const HUDDifficultyScreen: FC<HUDDifficultyScreenProps> = ({
  onBack,
  onContinue,
}) => {
  const { t } = useTranslation();
  const difficulty = useSaveStore(saveDifficultySelector);
  const setDifficulty = useSaveStore(setSaveDifficultySelector);

  return (
    <UICard className="h-full w-full bg-transparent" data-testid="difficulty-screen">
      <UICardHeader>
        <UICardTitle>
          <UIButton onClick={onBack} variant="ghost" size="icon">
            <Icon name="ArrowLeft" />
          </UIButton>
          <UITypography variant="h4">{t("menu.difficulty")}</UITypography>
        </UICardTitle>
        <UICardDescription>{t("menu.difficultyScreenDescription")}</UICardDescription>
      </UICardHeader>
      <UICardContent className="min-h-0 flex-1 flex flex-col gap-4 overflow-y-auto">
        <div
          role="radiogroup"
          aria-label={t("menu.difficulty")}
          className="flex flex-col gap-2"
        >
          {DIFFICULTY_IDS.map((id) => {
            const active = id === difficulty;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={active}
                data-testid={`difficulty-option-${id}`}
                onClick={() => setDifficulty(id)}
                className={cn(
                  "flex flex-col gap-1 rounded-xl border p-3 text-left transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
                  active
                    ? "border-primary/60 bg-primary/10 ring-1 ring-primary/35"
                    : "border-border/60 bg-card/90 hover:border-primary/35 hover:bg-muted/40"
                )}
              >
                <div className="flex items-center gap-2">
                  <Icon
                    name={active ? "Check" : "ChevronRight"}
                    color={active ? "primary" : "muted"}
                    size={16}
                    className="shrink-0"
                  />
                  <UITypography variant="medium" className="tracking-wide">
                    {t(DIFFICULTY_LABEL_KEYS[id])}
                  </UITypography>
                </div>
                <UICardDescription className="p-0">
                  {t(DIFFICULTY_DESCRIPTION_KEYS[id])}
                </UICardDescription>
              </button>
            );
          })}
        </div>
        <UIButton
          data-testid="difficulty-continue"
          onClick={onContinue}
          variant="default"
          className="mt-auto w-full justify-center"
        >
          {t("menu.difficultyContinue")}
        </UIButton>
      </UICardContent>
    </UICard>
  );
};