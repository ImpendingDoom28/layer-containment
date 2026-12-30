import type { FC, ReactNode } from "react";

import { Icon, type IconColor, type IconName } from "../../kit/Icon";
import { UITypography } from "../../kit/UITypography";

// The square 3D preview box that replaces the old colored icon circle in the
// card header (tower shop uses its own box; this one sits in the header). The
// mid-gray backdrop keeps the undiscovered silhouette (a dark flat material)
// clearly readable against the near-black card.
export const PREVIEW_BOX_CLASSES =
  "h-16 w-16 shrink-0 overflow-hidden rounded-md bg-gray-500 ring-1 ring-border/50 absolute";

type AlmanacStatRowProps = {
  icon: IconName;
  iconColor?: IconColor;
  label: string;
  value: ReactNode;
};

export const AlmanacStatRow: FC<AlmanacStatRowProps> = ({
  icon,
  iconColor,
  label,
  value,
}) => (
  <div className="flex min-w-0 items-center gap-1.5">
    <Icon name={icon} color={iconColor} size={12} className="shrink-0" />
    <UITypography variant="small" className="shrink-0 text-muted-foreground">
      {label}:
    </UITypography>
    <UITypography
      variant="small"
      className="truncate"
      whiteSpace="nowrap"
      title={typeof value === "string" ? value : undefined}
    >
      {value}
    </UITypography>
  </div>
);
