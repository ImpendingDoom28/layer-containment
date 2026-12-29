import { Suspense, useCallback, useState } from "react";
import { useTranslation } from "react-i18next";

import { HUDLoading } from "../hud/HUDLoading";
import { HUDTestingLevel } from "../hud/HUDTestingLevel";
import { TestingLevelScene } from "../scenes/testingLevel/TestingLevelScene";
import { PostFX } from "../scenes/shared/PostFX";
import { useGameSystem } from "../../core/hooks/useGameSystem";
import { useLoadingTransition } from "../../core/hooks/useLoadingTransition";
import { LodProvider, type LodMode } from "../../core/contexts/LodContext";
import { SimulationClockProvider } from "../../core/contexts/SimulationClockContext";
import { WaterClockProvider } from "../../core/contexts/WaterClockContext";
import { PageWrapper } from "./PageWrapper";
import { AppCanvas } from "../scenes/shared/AppCanvas";

type TestingLevelPageProps = {
  onBackToMenu: () => void;
};

export const TestingLevelPage = ({ onBackToMenu }: TestingLevelPageProps) => {
  const { t } = useTranslation();
  const { isGameConfigLoaded } = useGameSystem();

  // The showcase inspects the full-detail models by default; the toggle flips
  // the scene to the distance-based LOD so the baked mid/low variants (and the
  // runtime-decimated fallback) can be checked the way the game renders them.
  const [lodMode, setLodMode] = useState<LodMode>("none");

  // Loading stays mounted while its text slides out; only the finished
  // animation (or the reduced-motion path) unmounts it.
  const {
    isShowing: isShowingLoading,
    isClosing: isClosingLoading,
    onExited: handleLoadingExited,
  } = useLoadingTransition(isGameConfigLoaded);

  const onNavigateBack = useCallback(() => {
    onBackToMenu();
  }, [onBackToMenu]);

  return (
    <PageWrapper>
      {isShowingLoading && (
        <HUDLoading
          message={t("common.loading")}
          closing={isClosingLoading}
          onExited={handleLoadingExited}
        />
      )}

      <AppCanvas testId="testing-level-canvas">
        <SimulationClockProvider>
          <WaterClockProvider>
            <LodProvider mode={lodMode}>
              <Suspense fallback={null}>
                {isGameConfigLoaded ? <TestingLevelScene /> : null}
              </Suspense>

              <PostFX />
            </LodProvider>
          </WaterClockProvider>
        </SimulationClockProvider>
      </AppCanvas>

      {isGameConfigLoaded ? (
        <HUDTestingLevel
          onBackToGame={onNavigateBack}
          lodMode={lodMode}
          onToggleLod={() =>
            setLodMode((mode) => (mode === "none" ? "lod" : "none"))
          }
        />
      ) : null}
    </PageWrapper>
  );
};
