import { useCallback } from "react";
import { WorldProvider } from "koota/react";

import { HUDStressLevel } from "../../ui/hud/HUDStressLevel";
import { StressLevelScene } from "../../render/scenes/stress/StressLevelScene";
import { world } from "../../game/ecs/world";

type StressLevelPageProps = {
  onBackToMenu: () => void;
};

/**
 * The stress-test scene as a top-level route (main app, hidden behind
 * `?m=debug`). The scene is self-contained (its own session, camera rig,
 * unattended driver, and live-metrics overlay); the page provides the shared
 * world and the back-to-menu HUD.
 */
export const StressLevelPage = ({ onBackToMenu }: StressLevelPageProps) => {
  const onNavigateBack = useCallback(() => {
    onBackToMenu();
  }, [onBackToMenu]);

  return (
    <div className="fixed inset-0">
      <WorldProvider world={world}>
        <StressLevelScene />
        <HUDStressLevel onBackToMenu={onNavigateBack} />
      </WorldProvider>
    </div>
  );
};
