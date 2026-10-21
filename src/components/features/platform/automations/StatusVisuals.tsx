import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

import { STATUS_LABEL } from "./catalog";

// How a workflow's state reads at a glance (list, row actions, editor):
// Activ is green with a live pulsing dot, Pe pauză amber, Ciornă grey. The
// run and pause buttons carry a coloured, pulsing icon. Every pulse is
// motion-safe: with reduced motion the colour alone carries the state.

const TONE = {
  active: { badge: "border-success bg-success-soft text-success", dot: "bg-success" },
  paused: { badge: "border-warning bg-warning-soft text-warning", dot: "bg-warning" },
  draft: { badge: "border-border-muted bg-surface-card text-muted-foreground", dot: "bg-faint" },
} as const;

export function WorkflowStatusBadge({ status, className }: { status: string; className?: string }) {
  const tone = TONE[status as keyof typeof TONE] ?? TONE.draft;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 border px-2 py-0.5 font-mono text-[11px] font-medium uppercase tracking-[0.04em]",
        tone.badge,
        className,
      )}
    >
      <span className="relative flex size-2" aria-hidden>
        {status === "active" && <span className={cn("absolute inline-flex size-full rounded-full opacity-60 motion-safe:animate-ping", tone.dot)} />}
        <span className={cn("relative inline-flex size-2 rounded-full", tone.dot)} />
      </span>
      {STATUS_LABEL[status] ?? status}
    </span>
  );
}

const ICON_TONE = {
  primary: { icon: "text-primary", ring: "bg-primary/30" },
  success: { icon: "text-success", ring: "bg-success/30" },
  warning: { icon: "text-warning", ring: "bg-warning/30" },
} as const;

/**
 * A coloured button icon with a soft pulse behind it. Put `group` on the
 * button: on hover (white text on the filled button) the icon turns white.
 */
export function PulseIcon({
  icon: Icon,
  tone,
  pulse = true,
}: {
  icon: LucideIcon;
  tone: keyof typeof ICON_TONE;
  pulse?: boolean;
}) {
  const t = ICON_TONE[tone];
  return (
    <span className="relative inline-flex size-4 items-center justify-center" aria-hidden>
      {pulse && (
        <span className={cn("absolute inline-flex size-full rounded-full motion-safe:animate-ping group-hover:bg-white/40", t.ring)} />
      )}
      <Icon className={cn("relative size-4 transition-colors duration-150 group-hover:text-white", t.icon)} />
    </span>
  );
}
