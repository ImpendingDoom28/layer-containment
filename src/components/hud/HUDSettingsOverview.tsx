import { FC } from "react";
import { useTranslation } from "react-i18next";

import { UICard, UICardContent, UICardHeader, UICardTitle } from "../ui/UICard";
import { UITypography } from "../ui/UITypography";
import { HUDSettingsAudioSection } from "./HUDSettingsAudioSection";
import { HUDSettingsControlsSection } from "./HUDSettingsControlsSection";
import { HUDSettingsGeneralSection } from "./HUDSettingsGeneralSection";
import { HUDSettingsQualitySection } from "./HUDSettingsQualitySection";
import { cn } from "../ui/lib/twUtils";

type HUDSettingsOverviewProps = {
  className?: string;
};

/**
 * The "all available settings" place: a read-only overview of every setting
 * the game exposes — General, Quality, Audio, and Controls — composed from the
 * same section components the Settings chapter uses, so the overview and the
 * chapter can never drift apart. The Settings sections remain the place to
 * change the values.
 */
export const HUDSettingsOverview: FC<HUDSettingsOverviewProps> = ({
  className,
}) => {
  const { t } = useTranslation();

  return (
    <UICard className={cn("h-full w-full bg-transparent", className)}>
      <UICardHeader>
        <UICardTitle>
          <UITypography variant="h4">
            {t("settingsOverview.title")}
          </UITypography>
        </UICardTitle>
      </UICardHeader>

      <UICardContent className="min-h-0 flex-1 gap-8 overflow-y-auto pr-1">
        <HUDSettingsGeneralSection />
        <HUDSettingsQualitySection />
        <HUDSettingsAudioSection />
        <HUDSettingsControlsSection />
      </UICardContent>
    </UICard>
  );
};