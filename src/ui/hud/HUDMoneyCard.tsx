import { FC, useEffect, useRef } from "react";
import { useQueryFirst, useTrait } from "koota/react";

import { useMoneyCounter } from "../../app/hooks/useMoneyCounter";
import { IsRun } from "../../game/ecs/traits/gameRun";
import { Money } from "../../game/ecs/traits/money";
import { GameEvent } from "../../game/types/enums/events";
import type { MoneyChangedData } from "../../game/types/game";
import { gameEvents } from "../../shared/eventEmitter";
import { UIMoney } from "../kit/UIMoney";
import type { UITypographyProps } from "../kit/UITypography";

const FLASH_CLASS = "is-flashing";
const FLASH_DURATION_MS = 600;

type HUDMoneyCardProps = {
  variant?: UITypographyProps["variant"];
  iconSize?: number;
  className?: string;
};

/**
 * The HUD money display: the number eases to its new value (~250ms ease-out,
 * pure DOM) and the color briefly flashes on every change (gold gain / red
 * spend), driven view-side by the `MONEY_CHANGED` event. Re-triggering uses
 * the remove-class / force-reflow / re-add dance; skipped under reduced motion.
 */
export const HUDMoneyCard: FC<HUDMoneyCardProps> = ({
  variant = "medium",
  iconSize,
  className,
}) => {
  // The balance lives on the world (the run entity).
  const runEntity = useQueryFirst(IsRun);
  const money = useTrait(runEntity, Money)?.balance ?? 0;
  const displayed = useMoneyCounter(money);
  const flashRef = useRef<HTMLSpanElement | null>(null);
  const clearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const onMoneyChanged = (data: MoneyChangedData | undefined) => {
      if (!data) return;
      const element = flashRef.current;
      if (!element) return;

      element.dataset["moneyFlash"] = data.direction;
      element.classList.remove(FLASH_CLASS);
      // Force a reflow so re-adding the class restarts the animation.
      void element.offsetWidth;
      element.classList.add(FLASH_CLASS);

      if (clearTimerRef.current) clearTimeout(clearTimerRef.current);
      clearTimerRef.current = setTimeout(() => {
        element.classList.remove(FLASH_CLASS);
        clearTimerRef.current = null;
      }, FLASH_DURATION_MS);
    };

    const unsubscribe = gameEvents.on<MoneyChangedData>(
      GameEvent.MONEY_CHANGED,
      onMoneyChanged
    );
    return () => {
      unsubscribe();
      if (clearTimerRef.current) {
        clearTimeout(clearTimerRef.current);
        clearTimerRef.current = null;
      }
    };
  }, []);

  return (
    <span
      ref={flashRef}
      data-testid="money-card-flash"
      data-money-flash="increase"
      className={`money-flash inline-flex items-center ${className ?? ""}`}
    >
      <UIMoney money={displayed} variant={variant} iconSize={iconSize} />
    </span>
  );
};

HUDMoneyCard.displayName = "HUDMoneyCard";
