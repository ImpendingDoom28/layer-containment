import type { FC, ReactNode } from "react";

import { Icon } from "./Icon";
import { UIButton } from "./buttons/UIButton";
import { UIModal } from "./UIModal";

export type UIConfirmModalProps = {
  open: boolean;
  title: string;
  message: ReactNode;
  /** Defaults to "Confirm". */
  confirmLabel?: string;
  /** Defaults to "Cancel". */
  cancelLabel?: string;
  className?: string;
  onConfirm: () => void;
  /** Called when the open state changes, including dismissals. */
  onOpenChange?: (open: boolean) => void;
};

/** A shared confirm dialog built on top of the common modal. Escape, backdrop
 * click, or the cancel button dismiss the modal through `onOpenChange`. */
export const UIConfirmModal: FC<UIConfirmModalProps> = ({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  className,
  onConfirm,
  onOpenChange,
}) => {
  return (
    <UIModal
      open={open}
      title={title}
      icon={<Icon name="AlertTriangle" color="destructive" size={16} />}
      className={className}
      role="alertdialog"
      footer={
        <>
          <UIButton variant="ghost" onClick={() => onOpenChange?.(false)}>
            {cancelLabel}
          </UIButton>
          <UIButton variant="destructive" onClick={onConfirm}>
            {confirmLabel}
          </UIButton>
        </>
      }
      onOpenChange={onOpenChange}
    >
      {message}
    </UIModal>
  );
};
