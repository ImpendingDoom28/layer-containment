import { FC } from "react";
import { useTranslation } from "react-i18next";

import { UICheckbox } from "../ui/UICheckbox";
import { UITypography } from "../ui/UITypography";
import { UISelect } from "../ui/UISelect";
import {
  LANGUAGE_IDS,
  LANGUAGE_NAMES,
  type LanguageId,
} from "../../core/i18n/languages";
import {
  DIFFICULTY_IDS,
  type DifficultyId,
} from "../../core/configs/difficultyConfig";
import {
  languageSelector,
  pauseWhenTabHiddenSelector,
  setLanguageSelector,
  setPauseWhenTabHiddenSelector,
  useSettingsStore,
} from "../../core/stores/useSettingsStore";
import {
  saveDifficultySelector,
  setSaveDifficultySelector,
  useSaveStore,
} from "../../core/stores/useSaveStore";

const DIFFICULTY_LABEL_KEYS = {
  easy: "menu.difficultyEasy",
  normal: "menu.difficultyNormal",
  hard: "menu.difficultyHard",
} as const satisfies Record<DifficultyId, string>;

export const HUDSettingsGeneralSection: FC = () => {
  const { t } = useTranslation();
  const pauseWhenTabHidden = useSettingsStore(pauseWhenTabHiddenSelector);
  const setPauseWhenTabHidden = useSettingsStore(setPauseWhenTabHiddenSelector);
  const language = useSettingsStore(languageSelector);
  const setLanguage = useSettingsStore(setLanguageSelector);
  const difficulty = useSaveStore(saveDifficultySelector);
  const setDifficulty = useSaveStore(setSaveDifficultySelector);

  return (
    <section className="flex flex-col gap-4">
      <UITypography variant="body">{t("settings.general")}</UITypography>
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor="settings-language"
          className="text-sm font-medium leading-none"
        >
          {t("settings.language")}
        </label>
        <UISelect
          id="settings-language"
          className="ml-auto"
          value={language}
          aria-label={t("settings.language")}
          onChange={(event) =>
            setLanguage(event.target.value as LanguageId)
          }
        >
          {LANGUAGE_IDS.map((languageId) => (
            <option key={languageId} value={languageId}>
              {LANGUAGE_NAMES[languageId]}
            </option>
          ))}
        </UISelect>
      </div>
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor="settings-difficulty"
          className="text-sm font-medium leading-none"
        >
          {t("settings.difficulty")}
        </label>
        <UISelect
          id="settings-difficulty"
          data-testid="difficulty-select"
          className="ml-auto"
          value={difficulty}
          aria-label={t("settings.difficulty")}
          onChange={(event) =>
            setDifficulty(event.target.value as DifficultyId)
          }
        >
          {DIFFICULTY_IDS.map((difficultyId) => (
            <option key={difficultyId} value={difficultyId}>
              {t(DIFFICULTY_LABEL_KEYS[difficultyId])}
            </option>
          ))}
        </UISelect>
      </div>
      <UITypography variant="small" className="text-muted-foreground">
        {t("settings.difficultyHint")}
      </UITypography>
      <div className="flex items-start gap-2">
        <UICheckbox
          id="pause-when-tab-hidden"
          checked={pauseWhenTabHidden}
          onCheckedChange={(checked) => setPauseWhenTabHidden(checked === true)}
        />
        <div className="flex flex-col gap-1">
          <label
            htmlFor="pause-when-tab-hidden"
            className="text-sm font-medium leading-none"
          >
            {t("settings.pauseWhenTabHidden")}
          </label>
          <UITypography variant="small" className="text-muted-foreground">
            {t("settings.pauseWhenTabHiddenHint")}
          </UITypography>
        </div>
      </div>
    </section>
  );
};
