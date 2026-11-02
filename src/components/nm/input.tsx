import * as React from "react";

import { cn } from "@/lib/utils";

// NeuralMed DS text input (docs/design.md § Components): white field, 1px ink
// border, zero radius, mono 14px; focus swaps the border to primary (plus the
// #005FCC outline); error swaps it to danger. Label above in mono uppercase
// caption.
function NMInput({
  className,
  ...props
}: React.ComponentProps<"input">) {
  return (
    <input
      data-slot="nm-input"
      className={cn(
        "w-full rounded-none border border-border bg-card px-3 py-3 font-mono text-sm tracking-[0.04em] text-foreground transition-colors duration-150 ease-out outline-none placeholder:text-faint focus-visible:border-primary focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring disabled:cursor-default disabled:bg-surface-card disabled:text-muted-foreground aria-invalid:border-destructive",
        className,
      )}
      {...props}
    />
  );
}

// Multi-line variant of NMInput — same DS treatment.
function NMTextarea({
  className,
  ...props
}: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="nm-textarea"
      className={cn(
        "min-h-24 w-full rounded-none border border-border bg-card px-3 py-3 font-mono text-sm tracking-[0.04em] text-foreground transition-colors duration-150 ease-out outline-none placeholder:text-faint focus-visible:border-primary focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring disabled:cursor-default disabled:bg-surface-card disabled:text-muted-foreground aria-invalid:border-destructive",
        className,
      )}
      {...props}
    />
  );
}

function NMLabel({
  className,
  ...props
}: React.ComponentProps<"label">) {
  return (
    <label
      data-slot="nm-label"
      className={cn(
        "font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

// Field = label + control + hint/error line, per the DS Input spec. The
// error message is announced (role="alert") and associated to the control
// via aria-describedby; children get aria-invalid when in error. A required
// field shows a red asterisk after its label and gets aria-required.
function NMField({
  label,
  htmlFor,
  error,
  hint,
  required,
  children,
  className,
}: {
  label?: string;
  htmlFor?: string;
  error?: string | null;
  hint?: string;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  const messageId = htmlFor ? `${htmlFor}-message` : undefined;
  const describedChildren =
    htmlFor && React.isValidElement<Record<string, unknown>>(children)
      ? React.cloneElement(children, {
          "aria-invalid": error ? true : undefined,
          "aria-describedby": error || hint ? messageId : undefined,
          ...(required ? { "aria-required": true } : {}),
        })
      : children;

  return (
    // content-start: in a form grid the row is as tall as its tallest field;
    // a field without a hint must not stretch its input to match. min-w-0: a
    // long select value must not push its column wider than its neighbour's
    // (grid-cols-1 is minmax(0, 1fr), so the value truncates instead).
    <div className={cn("grid min-w-0 grid-cols-1 content-start gap-2", className)}>
      {label && (
        <NMLabel htmlFor={htmlFor}>
          {label}
          {required && <RequiredMark />}
        </NMLabel>
      )}
      {describedChildren}
      {(error || hint) && (
        <p
          id={messageId}
          role={error ? "alert" : undefined}
          className={cn(
            "font-mono text-xs uppercase tracking-[0.04em]",
            error ? "text-destructive" : "text-faint",
          )}
        >
          {error || hint}
        </p>
      )}
    </div>
  );
}

// The red asterisk after a required field's label. Screen readers get
// aria-required on the control instead.
function RequiredMark() {
  return (
    <span aria-hidden className="ml-1 text-destructive">
      *
    </span>
  );
}

export { NMField, NMInput, NMLabel, NMTextarea, RequiredMark };
