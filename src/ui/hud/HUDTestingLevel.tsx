import { FC } from "react";
import { useTranslation } from "react-i18next";

import type { LodMode } from "../../render/contexts/LodContext";
import { Icon } from "../kit/Icon";
import { HUDWrapper } from "./HUDWrapper";
import { UIButton } from "../kit/buttons/UIButton";
import { UITypography } from "../kit/UITypography";

type HUDTestingLevelProps = {
  onBackToGame: () => void;
  /** The scene's current LOD mode (the HUD lives outside the Canvas, so the
      page owns the mode and passes it down). */
  lodMode: LodMode;
  /** Flips the scene between the full-detail showcase and the distance LOD. */
  onToggleLod: () => void;
};

/**
 * Minimal HUD for the 3D asset showcase: a back button and a title/description
 * card, plus a LOD toggle so the baked mid/low variants can be inspected the
 * way the game renders them. The rest of the screen is left to the 3D canvas
 * (orbit + pan + zoom).
 */
export const HUDTestingLevel: FC<HUDTestingLevelProps> = ({
  onBackToGame,
  lodMode,
  onToggleLod,
}) => {
  const { t } = useTranslation();

  return (
    <HUDWrapper className="pointer-events-none">
      <div className="flex h-full flex-col items-start p-4 md:p-6">
        <div className="pointer-events-auto flex flex-col gap-3">
          <div className="flex gap-2">
            <UIButton
              variant="ghost"
              size="icon-sm"
              data-testid="testing-level-back"
              onClick={onBackToGame}
              title={t("testingLevel.backToMenu")}
              aria-label={t("testingLevel.backToMenu")}
              className="bg-card shadow-2xl"
            >
              <Icon name="ChevronLeft" />
            </UIButton>
            <UIButton
              variant="ghost"
              size="icon-sm"
              data-testid="testing-level-lod-toggle"
              onClick={onToggleLod}
              title={
                lodMode === "none"
                  ? t("testingLevel.lodOff")
                  : t("testingLevel.lodOn")
              }
              aria-label={
                lodMode === "none"
                  ? t("testingLevel.lodOff")
                  : t("testingLevel.lodOn")
              }
              className="bg-card shadow-2xl"
            >
              <Icon
                name="Layers"
                color={lodMode === "none" ? "muted" : "primary"}
              />
            </UIButton>
          </div>

          <div className="max-w-xs bg-card/90 p-4 shadow-2xl">
            <UITypography variant="h3" className="text-foreground">
              {t("testingLevel.title")}
            </UITypography>
            <UITypography variant="body" className="mt-2 text-muted-foreground">
              {t("testingLevel.description")}
            </UITypography>
            <UITypography variant="body" className="mt-2 text-muted-foreground">
              {t("testingLevel.controls")}
            </UITypography>
          </div>
        </div>
      </div>
    </HUDWrapper>
  );
};
