import { cva } from "class-variance-authority";
import { ClipboardPen, DoorOpen, Globe, MessageCircle, Phone, Video, type LucideIcon } from "lucide-react";

import { Hint } from "@/components/ui/hint";
import { CHANNEL_LABEL_RO } from "@/features/schedule/channels";
import type { AppointmentChannel, TEventColor } from "./types";

// Shared status-color styling for appointment badges/blocks/cards. One
// definition instead of big-calendar's per-component copies; colors ride the
// NeuralMed tokens (opacity mixes so both themes work without extra vars):
// indigo = booked (brand primary), teal = confirmed (success), amber =
// no-show (warning), gray = completed, red = danger (unused in the grid).

export const eventColorVariants = cva("", {
  variants: {
    color: {
      indigo:
        "border-primary/40 bg-primary/10 text-primary-strong dark:text-primary [&_.event-dot]:fill-primary",
      teal: "border-success/40 bg-success/10 text-success [&_.event-dot]:fill-success",
      amber:
        "border-warning/40 bg-warning/10 text-warning [&_.event-dot]:fill-warning",
      gray: "border-border-muted bg-muted text-muted-foreground [&_.event-dot]:fill-muted-foreground",
      red: "border-destructive/40 bg-destructive/10 text-destructive [&_.event-dot]:fill-destructive",
      // Dot variants: neutral chrome, only the dot carries the color.
      "indigo-dot": "border-border-muted bg-card [&_.event-dot]:fill-primary",
      "teal-dot": "border-border-muted bg-card [&_.event-dot]:fill-success",
      "amber-dot": "border-border-muted bg-card [&_.event-dot]:fill-warning",
      "gray-dot":
        "border-border-muted bg-card [&_.event-dot]:fill-muted-foreground",
      "red-dot": "border-border-muted bg-card [&_.event-dot]:fill-destructive",
    },
  },
  defaultVariants: { color: "indigo-dot" },
});

export type EventColorKey = TEventColor | `${TEventColor}-dot`;

export function eventColorKey(
  color: TEventColor,
  badgeVariant: "dot" | "colored" | "mixed",
): EventColorKey {
  return badgeVariant === "dot" ? (`${color}-dot` as EventColorKey) : color;
}

export function EventDot({ className }: { className?: string }) {
  return (
    <svg width="8" height="8" viewBox="0 0 8 8" className={className}>
      <circle cx="4" cy="4" r="4" />
    </svg>
  );
}

// Channel provenance icon (TASK-048: "channel icons") — how the booking
// entered the calendar. A Record, so a new Canal cannot go without one.
const CHANNEL_ICON: Record<AppointmentChannel, LucideIcon> = {
  whatsapp: MessageCircle,
  phone_ai: Phone,
  portal: Globe,
  direct: DoorOpen,
  staff: ClipboardPen,
};

// How each channel reads in the icon's hint: who made the booking.
const CHANNEL_HINT: Record<AppointmentChannel, string> = {
  whatsapp: "Programată prin WhatsApp",
  phone_ai: "Programată la telefon, de Recepția AI",
  portal: "Programată de pacient, din portal",
  direct: "Venit direct, fără programare",
  staff: "Programată de cabinet",
};

export function ChannelIcon({
  channel,
  className,
}: {
  channel: AppointmentChannel;
  className?: string;
}) {
  const Icon = CHANNEL_ICON[channel];
  // Named in Romanian for screen readers (it used to read the raw key,
  // "phone_ai"); the hint says who made the booking.
  return (
    <Hint text={CHANNEL_HINT[channel]}>
      <Icon className={className} role="img" aria-label={CHANNEL_LABEL_RO[channel]} />
    </Hint>
  );
}

/** A Teleconsultație's mark on its card (#252): nothing for a visit in the cabinet. */
export function VideoMark({ modality, className }: { modality?: "office" | "video"; className?: string }) {
  if (modality !== "video") return null;
  return (
    <Hint text="Teleconsultație: prin video, din portal">
      <Video className={className} role="img" aria-label="Teleconsultație" />
    </Hint>
  );
}
