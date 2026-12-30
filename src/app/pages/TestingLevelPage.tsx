import { Suspense, useCallback, useState } from "react";
import { useTranslation } from "react-i18next";

import { useSceneModels } from "../../render/hooks/useSceneModels";
import { HUDLoading } from "../../ui/hud/HUDLoading";
import { HUDTestingLevel } from "../../ui/hud/HUDTestingLevel";
import { TestingLevelScene } from "../../render/scenes/testingLevel/TestingLevelScene";
import { PostFX } from "../../render/scenes/shared/PostFX";
import { useGameSystem } from "../hooks/useGameSystem";
import { useLoadingTransition } from "../hooks/useLoadingTransition";
import { LodProvider, type LodMode } from "../../render/contexts/LodContext";
import { SimulationClockProvider } from "../../render/contexts/SimulationClockContext";
import { WaterClockProvider } from "../../render/contexts/WaterClockContext";
import { PageWrapper } from "./PageWrapper";
import { AppCanvas } from "../../render/scenes/shared/AppCanvas";

type TestingLevelPageProps = {
  onBackToMenu: () => void;
};

export const TestingLevelPage = ({ onBackToMenu }: TestingLevelPageProps) => {
  const { t } = useTranslation();
  const { isGameConfigLoaded } = useGameSystem();
  const modelsReady = useSceneModels("level_testing");
  const ready = isGameConfigLoaded && modelsReady;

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
  } = useLoadingTransition(ready);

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
                {ready ? <TestingLevelScene /> : null}
              </Suspense>

              <PostFX />
            </LodProvider>
          </WaterClockProvider>
        </SimulationClockProvider>
      </AppCanvas>

      {ready ? (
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
