import { getRunStatus } from "@/game/ecs/selectors/runStatus";
import { useFrame } from "@react-three/fiber";
import { useWorld } from "koota/react";
import { upgradeActions } from "../../../../game/ecs/actions/upgradeActions";
import { IsRun, PendingUpgrade } from "../../../../game/ecs/traits/gameRun";

/** Unattended driver: auto-picks gates, auto-starts waves, restarts forever. */
export const StressAutoDriver = ({
  startWave,
  restart,
}: {
  startWave: () => void;
  restart: () => void;
}) => {
  const world = useWorld();
  useFrame(() => {
    const gameStatus = getRunStatus(world);

    if (gameStatus === "won" || gameStatus === "gameOver") {
      restart();
      return;
    }
    if (gameStatus !== "playing") {
      return;
    }

    const first = world.queryFirst(IsRun)?.get(PendingUpgrade)?.[0];
    if (first) {
      upgradeActions(world).pickUpgrade(first);
      return;
    }

    // startWave() is a no-op unless the wave is ready, so it's safe every frame.
    startWave();
  });
  return null;
};
