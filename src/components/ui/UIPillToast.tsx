import { FC } from "react";

import { cn } from "./lib/twUtils";
import { Icon, type IconColor, type IconName } from "./Icon";
import { UITypography } from "./UITypography";
import { UIButton } from "./buttons/UIButton";
import { useIsMobile } from "../../core/hooks/useIsMobile";

type UIPillToastProps = {
  /** Icon shown at the left of the pill. */
  icon: IconName;
  /** Icon color variant (omit for the foreground/white variant). */
  iconColor?: IconColor;
  /** The message line. */
  message: string;
  /** When set, a dismiss (X) button is rendered on the right. */
  onDismiss?: () => void;
  /** Aria label for the dismiss button. */
  dismissLabel: string;
  /** Test id for the toast container (forwarded to the root element). */
  testId?: string;
  /** Test id for the dismiss button. */
  dismissTestId?: string;
};

/**
 * A small, self-positioning toast pill. The entrance animation lives on the
 * inner pill while the positioning lives on the wrapper. Presentational only.
 */
export const UIPillToast: FC<UIPillToastProps> = ({
  icon,
  iconColor,
  message,
  onDismiss,
  dismissLabel,
  testId,
  dismissTestId,
}) => {
  const isMobile = useIsMobile();

  return (
    <div
      data-testid={testId}
      className={cn(
        "pointer-events-none absolute z-(--z-toast)",
        isMobile
          ? "left-1/2 top-2 -translate-x-1/2"
          : "bottom-4 right-4"
      )}
    >
      <div className="animate-ui-pill-toast pointer-events-auto flex items-center gap-2 rounded-full bg-card/90 px-3 py-1.5 shadow-lg backdrop-blur-sm">
        <Icon name={icon} color={iconColor} size={14} />
        <UITypography
          variant="small"
          className="whitespace-nowrap text-foreground"
        >
          {message}
        </UITypography>
        {onDismiss && (
          <UIButton
            variant="ghost"
            size="icon-xs"
            aria-label={dismissLabel}
            data-testid={dismissTestId}
            onClick={onDismiss}
            className="-mr-1"
          >
            <Icon name="X" size={12} />
          </UIButton>
        )}
      </div>
    </div>
  );
};

UIPillToast.displayName = "UIPillToast";
