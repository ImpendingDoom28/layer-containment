import * as React from "react";
import { Checkbox as CheckboxPrimitive } from "radix-ui";

import { Icon } from "./Icon";
import { cn } from "./lib/twUtils";

type UICheckboxProps = React.ComponentProps<
  typeof CheckboxPrimitive.Root
> & {
  /** Display-only "failed" state: a red X instead of the check indicator. */
  failed?: boolean;
};

function UICheckbox({ className, failed = false, ...props }: UICheckboxProps) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        "border-input bg-background focus-visible:border-ring focus-visible:ring-ring/50 data-[state=checked]:bg-primary data-[state=checked]:border-primary data-[state=checked]:text-primary-foreground flex size-4 shrink-0 items-center justify-center rounded-none border outline-none focus-visible:ring-1 disabled:cursor-not-allowed disabled:opacity-50",
        // A failed box stays fully opaque even when disabled.
        failed && "border-destructive text-destructive disabled:opacity-100",
        className
      )}
      {...props}
      // Spread conditionally so a non-failed box keeps Radix's generated state.
      {...(failed ? { "data-state": "failed" } : {})}
    >
      <CheckboxPrimitive.Indicator forceMount={failed || undefined}>
        <Icon
          name={failed ? "X" : "Check"}
          color={failed ? "destructive" : undefined}
          size={12}
        />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

export { UICheckbox };
