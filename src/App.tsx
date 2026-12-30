import { FC, lazy, Suspense } from "react";
import { Navigate, Route, Routes, useNavigate } from "react-router-dom";
import { WorldProvider } from "koota/react";
import { useTranslation } from "react-i18next";

import { HUDLoading } from "./ui/hud/HUDLoading";
import { GamePage } from "./app/pages/GamePage";
import { useGameAudioSystem } from "./app/audio/useGameAudioSystem";
import { isDebugFlag } from "./app/flags/isDebugFlag";
import { useGameBootstrap } from "./app/hooks/useGameSystem";
import { world } from "./game/ecs/world";

const LevelEditorPage = lazy(() =>
  import("./app/pages/LevelEditorPage").then((mod) => ({
    default: mod.LevelEditorPage,
  }))
);

const TestingLevelPage = lazy(() =>
  import("./app/pages/TestingLevelPage").then((mod) => ({
    default: mod.TestingLevelPage,
  }))
);

const StressLevelPage = lazy(() =>
  import("./app/pages/StressLevelPage").then((mod) => ({
    default: mod.StressLevelPage,
  }))
);

const AppRoutes: FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();

  useGameBootstrap();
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
            <GamePage
              onOpenLevelEditor={onOpenLevelEditor}
              onOpenTestingLevel={onOpenTestingLevel}
              onOpenStressLevel={onOpenStressLevel}
            />
          </WorldProvider>
        }
      />
      <Route
        path="/editor"
        element={
          <WorldProvider world={world}>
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
          </WorldProvider>
        }
      />
      <Route
        path="/testing-level"
        element={
          <WorldProvider world={world}>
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
