import { useEffect, type FC, type ReactNode } from "react";

import { Dialog as DialogPrimitive } from "radix-ui";

import { getCameraMovesForEvent } from "../../core/keybindings";
import {
  keybindingsSelector,
  useSettingsStore,
} from "../../core/stores/useSettingsStore";
import { cn } from "./lib/twUtils";
import {
  UICard,
  UICardContent,
  UICardFooter,
  UICardHeader,
  UICardTitle,
} from "./UICard";
import { UITypography } from "./UITypography";

export type UIModalProps = {
  /** Whether the modal is open. */
  open: boolean;
  /** Title shown in the modal header. */
  title: ReactNode;
  /** Icon rendered before the title. */
  icon?: ReactNode;
  /** Optional class name applied to the modal card. */
  className?: string;
  /** ARIA role; use "alertdialog" for modals that demand a decision. */
  role?: "dialog" | "alertdialog";
  /** Body content shown under the title. */
  children: ReactNode;
  /** Footer content (typically action buttons). */
  footer?: ReactNode;
  /** Whether clicking the backdrop dismisses the modal. Set to false for
   * modals the player must explicitly acknowledge. */
  dismissible?: boolean;
  /** Called when the open state changes, including dismissals. */
  onOpenChange?: (open: boolean) => void;
};

/**
 * A shared centered modal dialog.
 */
export const UIModal: FC<UIModalProps> = ({
  open,
  title,
  icon,
  className,
  role = "dialog",
  dismissible = true,
  children,
  footer,
  onOpenChange,
}) => {
  const keybindings = useSettingsStore(keybindingsSelector);

  // Radix only swallows the Escape keydown; camera-control keys would
  // otherwise bubble to the game's window listener. Block them in the capture
  // phase on document — the dialog content is portaled outside the React
  // root, so a React onKeyDown on it would never fire for these.
  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (getCameraMovesForEvent(keybindings, e, "down").length > 0) {
        e.stopPropagation();
      }
    };

    document.addEventListener("keydown", handleKeyDown, { capture: true });
    return () =>
      document.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [open, keybindings]);

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) return;
    onOpenChange?.(false);
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={handleOpenChange}>
      <DialogPrimitive.Portal>
        {/* The overlay and the card both block game camera control. */}
        <DialogPrimitive.Overlay
          data-game-camera-block
          className="fixed inset-0 z-(--z-modal) bg-black/60"
        />
        <DialogPrimitive.Content
          data-game-camera-block
          role={role}
          // Keep the Escape keydown from bubbling to window listeners, so
          // dismissing a modal does not also toggle the game menu.
          onEscapeKeyDown={(e) => e.stopPropagation()}
          onInteractOutside={(e) => {
            if (!dismissible) e.preventDefault();
          }}
          className="fixed left-1/2 top-1/2 z-(--z-modal) -translate-x-1/2 -translate-y-1/2 w-[min(100%-2rem,28rem)] outline-none"
        >
          <UICard
            className={cn(
              "mx-auto w-full max-w-sm animate-in fade-in zoom-in-95 duration-150",
              className
            )}
          >
            <UICardHeader>
              <UICardTitle className="gap-x-2">
                {icon}
                <DialogPrimitive.Title asChild>
                  <UITypography variant="h4" className="text-base">
                    {title}
                  </UITypography>
                </DialogPrimitive.Title>
              </UICardTitle>
            </UICardHeader>
            <DialogPrimitive.Description asChild>
              <UICardContent>{children}</UICardContent>
            </DialogPrimitive.Description>
            {footer !== undefined && (
              <UICardFooter className="justify-end gap-6">
                {footer}
              </UICardFooter>
            )}
          </UICard>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
};
