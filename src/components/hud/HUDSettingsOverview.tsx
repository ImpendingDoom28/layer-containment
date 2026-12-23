import { FC } from "react";
import { useTranslation } from "react-i18next";

import { Icon } from "../ui/Icon";
import { UIButton } from "../ui/buttons/UIButton";
import { UICard, UICardContent, UICardHeader, UICardTitle } from "../ui/UICard";
import { UITypography } from "../ui/UITypography";
import { HUDSettingsAudioSection } from "./HUDSettingsAudioSection";
import { HUDSettingsControlsSection } from "./HUDSettingsControlsSection";
import { HUDSettingsGeneralSection } from "./HUDSettingsGeneralSection";
import { HUDSettingsQualitySection } from "./HUDSettingsQualitySection";
import { cn } from "../ui/lib/twUtils";

type HUDSettingsOverviewProps = {
  className?: string;
  onBack?: () => void;
};

/**
 * The "all available settings" place: an overview of every setting the game
 * exposes — General, Quality, Audio, and Controls — composed from the same
 * section components the Settings chapter uses, so the overview and the chapter
 * can never drift apart. It is reachable from the game menu as a sub-view; it
 * reuses the editable sections, so changing a value here writes the same
 * persisted settings store the Settings chapter uses.
 */
export const HUDSettingsOverview: FC<HUDSettingsOverviewProps> = ({
  className,
  onBack,
}) => {
  const { t } = useTranslation();

  return (
    <UICard className={cn("h-full w-full bg-transparent", className)}>
      <UICardHeader>
        <UICardTitle>
          {onBack && (
            <UIButton
              onClick={onBack}
              variant="ghost"
              size="icon"
              aria-label={t("common.back")}
            >
              <Icon name="ArrowLeft" />
            </UIButton>
          )}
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
