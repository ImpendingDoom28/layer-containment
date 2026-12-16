import { useFrame } from "@react-three/fiber";
import { useGameStore } from "../../../../core/stores/useGameStore";
import { useWorld } from "koota/react";
import { upgradeActions } from "../../../../core/ecs/actions/upgradeActions";
import { GameEvent } from "../../../../core/types/enums/events";
import { gameEvents } from "../../../../utils/eventEmitter";
import type { UpgradeGateRequestData } from "../../../../core/ecs/traits/event";
import { useEffect, useRef } from "react";

/**
 * Unattended driver: auto-picks upgrade gates, auto-starts waves, and
 * restarts the run forever after a win (or a defeat, just in case).
 */
export const StressAutoDriver = ({
  startWave,
  restart,
}: {
  startWave: () => void;
  restart: () => void;
}) => {
  const world = useWorld();
  // The gate is a view concern now: the wave system raises an
  // `UPGRADE_GATE_OPENED` bus event (carrying the catalog), so the driver
  // tracks the open gate locally and auto-picks from the drawn choices.
  const gateOpenRef = useRef(false);
  const choicesRef = useRef<UpgradeGateRequestData["upgradeIds"]>([]);

  useEffect(() => {
    const unsubscribe = gameEvents.on<UpgradeGateRequestData>(
      GameEvent.UPGRADE_GATE_OPENED,
      (data) => {
        gateOpenRef.current = true;
        choicesRef.current = data?.upgradeIds ?? [];
      }
    );
    return () => {
      unsubscribe();
    };
  }, []);

  useFrame(() => {
    const gameStatus = useGameStore.getState().gameStatus;

    if (gameStatus === "won" || gameStatus === "gameOver") {
      restart();
      return;
    }
    if (gameStatus !== "playing") {
      return;
    }

    if (gateOpenRef.current) {
      const first = choicesRef.current[0];
      if (first) {
        upgradeActions(world).pickUpgrade(first);
        gateOpenRef.current = false;
        choicesRef.current = [];
      } else {
        // Gate is open but has no options; unblock it defensively.
        gateOpenRef.current = false;
        choicesRef.current = [];
      }
      return;
    }

    // startWave() is a no-op unless the wave is actually ready to start,
    // so it is safe to call every frame.
    startWave();
  });
  return null;
};
