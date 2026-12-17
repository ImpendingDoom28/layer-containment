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
      // The event carries the catalog, not the drawn choices: filter it against
      // the run's current stack (the same derivation the panel uses) before
      // picking, so an already-maxed upgrade is never selected and the driver
      // keeps adding upgrades across gates.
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
      // No upgrade could be picked (the stack is maxed out): unblock the gate
      // so the driver does not stall on it.
      gateOpenRef.current = false;
      choicesRef.current = [];
      return;
    }

    // startWave() is a no-op unless the wave is actually ready to start,
    // so it is safe to call every frame.
    startWave();
  });
  return null;
};
