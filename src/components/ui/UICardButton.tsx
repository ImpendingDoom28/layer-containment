import { type FC, type ReactNode } from "react";

import {
  UICard,
  UICardContent,
  UICardDescription,
  UICardTitle,
} from "./UICard";
import { cn } from "./lib/twUtils";

export type UICardButtonProps = {
  /** Leading icon (e.g. a lock, radio check, or chevron). */
  icon?: ReactNode;
  /** Primary line of text. */
  title: ReactNode;
  /** Optional secondary lines rendered under the title. */
  descriptions?: ReactNode[];
  /** Staggered entrance delay in ms (matches the level picker's cascade). */
  animationDelayMs?: number;
  /**
   * Keeps a single-line title (no descriptions) at the same row height as a
   * filled row — title + gap + description line, border-box including the
   * content padding — and lets the row's `items-center` place the title at
   * the true vertical middle. Used by the profile screen's empty slots,
   * which must not grow an invisible second line that would push the title
   * above center.
   */
  centeredTitle?: boolean;
  /** Renders the card dimmed and non-interactive (locked / unavailable). */
  disabled?: boolean;
  /** Accessible label override when disabled (e.g. a "locked" hint). */
  disabledLabel?: string;
  /**
   * Marks this row as the current choice in a single-select list. When set,
   * the row renders as a radio (`role="radio"` + `aria-checked`) so screen
   * readers announce the selection state.
   */
  selected?: boolean;
  testId?: string;
  /** Extra classes on the outer <button> (e.g. flex sizing in a row). */
  className?: string;
  onClick?: () => void;
};

/**
 * A full-width, card-styled button — the shared "pick one of these" row used
 * by the level picker, the profile screen, and the difficulty chooser. It
 * wraps a `UICard` in a `<button>` so the whole row is the hit target, with
 * the same hover lift and focus ring the level rows use.
 */
export const UICardButton: FC<UICardButtonProps> = ({
  icon,
  title,
  descriptions = [],
  animationDelayMs = 0,
  centeredTitle = false,
  disabled = false,
  disabledLabel,
  selected,
  testId,
  className,
  onClick,
}) => {
  const isRadio = selected !== undefined;
  return (
    <button
      type="button"
      data-testid={testId}
      disabled={disabled}
      aria-disabled={disabled}
      aria-label={disabled ? disabledLabel : undefined}
      role={isRadio ? "radio" : undefined}
      aria-checked={isRadio ? selected : undefined}
      onClick={onClick}
      className={cn(
        "w-full text-left transition-all duration-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
        "rounded-xl",
        disabled && "cursor-not-allowed opacity-60 grayscale",
        className
      )}
      style={{ animationDelay: `${animationDelayMs}ms` }}
    >
      <UICard
        className={cn(
          "overflow-hidden border-border/60 bg-card/90 ring-1 ring-border/40",
          !disabled &&
            "transition-transform duration-300 hover:ring-primary/35 hover:translate-x-0.5"
        )}
      >
        <UICardContent
          className={cn(
            "flex flex-row items-center gap-3 p-3",
            // 62px = a filled slot's content block (padding 24 + title 20 +
            // gap 2 + one description line 16), border-box.
            centeredTitle && "min-h-[62px]"
          )}
        >
          {icon}
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <UICardTitle className="flex items-center gap-2 p-0">
              {title}
            </UICardTitle>
            {descriptions.map((description, index) => (
              <UICardDescription key={index} className="p-0">
                {description}
              </UICardDescription>
            ))}
          </div>
        </UICardContent>
      </UICard>
    </button>
  );
};
