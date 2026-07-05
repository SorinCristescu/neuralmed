"use client";

import * as React from "react";
import { OTPInput, OTPInputContext } from "input-otp";

import { cn } from "@/lib/utils";

// NeuralMed DS one-time-code input: square 40px slots, 1px ink borders,
// mono digits; the active slot's border swaps to primary (same treatment as
// NMInput focus). Built directly on the input-otp primitive.
function NMOtpSlot({ index }: { index: number }) {
  const ctx = React.useContext(OTPInputContext);
  const slot = ctx.slots[index];
  return (
    <div
      data-slot="nm-otp-slot"
      data-active={slot?.isActive || undefined}
      className={cn(
        "relative flex h-10 w-10 items-center justify-center border-y border-r border-border bg-white font-mono text-sm text-foreground transition-colors duration-150 ease-out first:border-l",
        slot?.isActive && "z-10 border-x border-primary",
      )}
    >
      {slot?.char}
      {slot?.hasFakeCaret && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="h-4 w-px animate-caret-blink bg-foreground duration-1000" />
        </div>
      )}
    </div>
  );
}

function NMOtp({
  length = 6,
  className,
  containerClassName,
  ...props
}: Omit<
  React.ComponentProps<typeof OTPInput>,
  "children" | "render" | "maxLength"
> & {
  length?: number;
}) {
  return (
    <OTPInput
      data-slot="nm-otp"
      maxLength={length}
      containerClassName={cn(
        "flex items-center has-disabled:opacity-100",
        containerClassName,
      )}
      className={cn("disabled:cursor-default", className)}
      {...props}
    >
      <div className="flex">
        {Array.from({ length }, (_, i) => (
          <NMOtpSlot key={i} index={i} />
        ))}
      </div>
    </OTPInput>
  );
}

export { NMOtp, NMOtpSlot };
