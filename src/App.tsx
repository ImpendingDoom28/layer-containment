import { FC, lazy, Suspense } from "react";
import { Navigate, Route, Routes, useNavigate } from "react-router-dom";
import { WorldProvider } from "koota/react";
import { useTranslation } from "react-i18next";

import { HUDLoading } from "./components/hud/HUDLoading";
import { GamePage } from "./components/pages/GamePage";
import { EntityIdProvider } from "./core/contexts/EntityIdContext";
import { useGameAudioSystem } from "./core/audio/useGameAudioSystem";
import { isDebugFlag } from "./core/flags/isDebugFlag";
import { editorWorld, world } from "./core/ecs/world";

const LevelEditorPage = lazy(() =>
  import("./components/pages/LevelEditorPage").then((mod) => ({
    default: mod.LevelEditorPage,
  }))
);

const TestingLevelPage = lazy(() =>
  import("./components/pages/TestingLevelPage").then((mod) => ({
    default: mod.TestingLevelPage,
  }))
);

const StressLevelPage = lazy(() =>
  import("./components/pages/StressLevelPage").then((mod) => ({
    default: mod.StressLevelPage,
  }))
);

const AppRoutes: FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();

  useGameAudioSystem();

  const onOpenLevelEditor = () => navigate("/editor");
  const onOpenTestingLevel = () => navigate("/testing-level");
  // Carry the debug flag in the target so reloading the stress page keeps the
  // flag (it is read from the URL once at boot) and the route stays accessible.
  const onOpenStressLevel = () => navigate("/stress?m=debug");
  const onOpenMainMenu = () => navigate("/");

  return (
    <Routes>
      <Route
        path="/"
        element={
          <WorldProvider world={world}>
            <EntityIdProvider>
              <GamePage
                onOpenLevelEditor={onOpenLevelEditor}
                onOpenTestingLevel={onOpenTestingLevel}
                onOpenStressLevel={onOpenStressLevel}
              />
            </EntityIdProvider>
          </WorldProvider>
        }
      />
      <Route
        path="/editor"
        element={
          <WorldProvider world={editorWorld}>
            <EntityIdProvider>
              <Suspense
                fallback={
                  <HUDLoading
                    className="fixed inset-0"
                    message={t("common.loadingEditor")}
                  />
                }
              >
                <LevelEditorPage onBackToGame={onOpenMainMenu} />
              </Suspense>
            </EntityIdProvider>
          </WorldProvider>
        }
      />
      <Route
        path="/testing-level"
        element={
          <WorldProvider world={world}>
            <EntityIdProvider>
              <Suspense
                fallback={
                  <HUDLoading
                    className="fixed inset-0"
                    message={t("common.loading")}
                  />
                }
              >
                <TestingLevelPage onBackToMenu={onOpenMainMenu} />
              </Suspense>
            </EntityIdProvider>
          </WorldProvider>
        }
      />
      <Route
        path="/stress"
        element={
          isDebugFlag ? (
            <Suspense
              fallback={
                <HUDLoading
                  className="fixed inset-0"
                  message={t("common.loading")}
                />
              }
            >
              <StressLevelPage onBackToMenu={() => navigate("/")} />
            </Suspense>
          ) : (
            <Navigate to="/" replace />
          )
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
};

export const App: FC = () => {
  return <AppRoutes />;
};
