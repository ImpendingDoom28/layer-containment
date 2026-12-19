import { FC } from "react";
import { useTranslation } from "react-i18next";

import { UICheckbox } from "../ui/UICheckbox";
import { UITypography } from "../ui/UITypography";
import {
  bloomEnabledSelector,
  motionBlurEnabledSelector,
  setBloomEnabledSelector,
  setMotionBlurEnabledSelector,
  setShadowsEnabledSelector,
  setUnifiedEnergyAccentsSelector,
  shadowsEnabledSelector,
  unifiedEnergyAccentsSelector,
  useSettingsStore,
} from "../../core/stores/useSettingsStore";

export const HUDSettingsQualitySection: FC = () => {
  const { t } = useTranslation();
  const bloomEnabled = useSettingsStore(bloomEnabledSelector);
  const setBloomEnabled = useSettingsStore(setBloomEnabledSelector);
  const shadowsEnabled = useSettingsStore(shadowsEnabledSelector);
  const setShadowsEnabled = useSettingsStore(setShadowsEnabledSelector);
  const motionBlurEnabled = useSettingsStore(motionBlurEnabledSelector);
  const setMotionBlurEnabled = useSettingsStore(setMotionBlurEnabledSelector);
  const unifiedEnergyAccents = useSettingsStore(unifiedEnergyAccentsSelector);
  const setUnifiedEnergyAccents = useSettingsStore(
    setUnifiedEnergyAccentsSelector
  );

  return (
    <section className="flex flex-col gap-4">
      <UITypography variant="body">{t("settings.quality")}</UITypography>
      <div className="flex items-start gap-2">
        <UICheckbox
          id="settings-bloom"
          checked={bloomEnabled}
          onCheckedChange={(checked) => setBloomEnabled(checked === true)}
        />
        <div className="flex flex-col gap-1">
          <label
            htmlFor="settings-bloom"
            className="text-sm font-medium leading-none"
          >
            {t("settings.bloom")}
          </label>
          <UITypography variant="small" className="text-muted-foreground">
            {t("settings.bloomHint")}
          </UITypography>
        </div>
      </div>
      <div className="flex items-start gap-2">
        <UICheckbox
          id="settings-shadows"
          checked={shadowsEnabled}
          onCheckedChange={(checked) => setShadowsEnabled(checked === true)}
        />
        <div className="flex flex-col gap-1">
          <label
            htmlFor="settings-shadows"
            className="text-sm font-medium leading-none"
          >
            {t("settings.shadows")}
          </label>
          <UITypography variant="small" className="text-muted-foreground">
            {t("settings.shadowsHint")}
          </UITypography>
        </div>
      </div>
      <div className="flex items-start gap-2">
        <UICheckbox
          id="settings-motion-blur"
          checked={motionBlurEnabled}
          onCheckedChange={(checked) => setMotionBlurEnabled(checked === true)}
        />
        <div className="flex flex-col gap-1">
          <label
            htmlFor="settings-motion-blur"
            className="text-sm font-medium leading-none"
          >
            {t("settings.motionBlur")}
          </label>
          <UITypography variant="small" className="text-muted-foreground">
            {t("settings.motionBlurHint")}
          </UITypography>
        </div>
      </div>
      <div className="flex items-start gap-2">
        <UICheckbox
          id="settings-unified-energy"
          checked={unifiedEnergyAccents}
          onCheckedChange={(checked) => setUnifiedEnergyAccents(checked === true)}
        />
        <div className="flex flex-col gap-1">
          <label
            htmlFor="settings-unified-energy"
            className="text-sm font-medium leading-none"
          >
            {t("settings.unifiedEnergy")}
          </label>
          <UITypography variant="small" className="text-muted-foreground">
            {t("settings.unifiedEnergyHint")}
          </UITypography>
        </div>
      </div>
    </section>
  );
};
