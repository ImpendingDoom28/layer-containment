import { Suspense, useCallback } from "react";
import { useTranslation } from "react-i18next";

import { useSceneModels } from "../../render/hooks/useSceneModels";
import { HUDLoading } from "../../ui/hud/HUDLoading";
import { HUDLevelEditor } from "../../editor/ui/HUDLevelEditor";
import { LevelEditorScene } from "../../editor/scene/LevelEditorScene";
import { PostFX } from "../../render/scenes/shared/PostFX";
import { useGameSystem } from "../hooks/useGameSystem";
import { useLoadingTransition } from "../hooks/useLoadingTransition";
import { SimulationClockProvider } from "../../render/contexts/SimulationClockContext";
import { WaterClockProvider } from "../../render/contexts/WaterClockContext";
import { PageWrapper } from "./PageWrapper";
import { AppCanvas } from "../../render/scenes/shared/AppCanvas";

type LevelEditorPageProps = {
  onBackToGame: () => void;
};

export const LevelEditorPage = ({ onBackToGame }: LevelEditorPageProps) => {
  const { t } = useTranslation();
  const { isGameConfigLoaded } = useGameSystem();
  const modelsReady = useSceneModels("editor");
  const ready = isGameConfigLoaded && modelsReady;

  // Loading stays mounted while its text slides out; only the finished
  // animation (or the reduced-motion path) unmounts it.
  const {
    isShowing: isShowingLoading,
    isClosing: isClosingLoading,
    onExited: handleLoadingExited,
  } = useLoadingTransition(ready);

  const onNavigateBack = useCallback(() => {
    onBackToGame();
  }, [onBackToGame]);

  return (
    <PageWrapper>
      {isShowingLoading && (
        <HUDLoading
          message={t("common.loadingEditor")}
          closing={isClosingLoading}
          onExited={handleLoadingExited}
        />
      )}

      <AppCanvas testId="editor-canvas">
        <SimulationClockProvider>
          <WaterClockProvider>
            <Suspense fallback={null}>
              {ready ? <LevelEditorScene /> : null}
            </Suspense>

            <PostFX />
          </WaterClockProvider>
        </SimulationClockProvider>
      </AppCanvas>

      {ready ? <HUDLevelEditor onBackToGame={onNavigateBack} /> : null}
    </PageWrapper>
  );
};
