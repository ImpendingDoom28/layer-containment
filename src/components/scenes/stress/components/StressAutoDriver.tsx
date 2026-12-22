import { useFrame } from "@react-three/fiber";
import { useGameStore } from "../../../../core/stores/useGameStore";
import { useWorld } from "koota/react";
import {
  getUpgradeChoiceOptions,
  upgradeActions,
} from "../../../../core/ecs/actions/upgradeActions";
import { GameEvent } from "../../../../core/types/enums/events";
import { gameEvents } from "../../../../utils/eventEmitter";
import type { UpgradeGateRequestData } from "../../../../core/ecs/traits/event";
import { IsRun, UpgradeStack } from "../../../../core/ecs/traits/gameRun";
import { useEffect, useRef } from "react";

/** Unattended driver: auto-picks gates, auto-starts waves, restarts forever. */
export const StressAutoDriver = ({
  startWave,
  restart,
}: {
  startWave: () => void;
  restart: () => void;
}) => {
  const world = useWorld();
  // The gate is a view concern: the driver tracks it locally.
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
      // Filter the catalog against the current stack before picking.
      const stack =
        world.queryFirst(IsRun)?.get(UpgradeStack) ?? [];
      const choices = getUpgradeChoiceOptions(stack, choicesRef.current);
      const first = choices[0];
      if (first) {
        const picked = upgradeActions(world).pickUpgrade(first);
        if (picked) {
          gateOpenRef.current = false;
          choicesRef.current = [];
          return;
        }
      }
      // Unblock the gate so the driver does not stall.
      gateOpenRef.current = false;
      choicesRef.current = [];
      return;
    }

    // startWave() is a no-op unless the wave is ready, so it's safe every frame.
    startWave();
  });
  return null;
};
