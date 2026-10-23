import type { AppointmentChannel } from "@/features/schedule/server/appointments";

/** The Canal of a Programare, as the calendar and the reports name it. */
export const CHANNEL_LABEL_RO: Record<AppointmentChannel, string> = {
  whatsapp: "WhatsApp",
  phone_ai: "Telefon (AI)",
  staff: "Recepție",
  portal: "Portal",
  direct: "Venit direct",
};

/** A channel read back from the database or a report row. */
export function channelLabel(channel: string): string {
  return (CHANNEL_LABEL_RO as Record<string, string>)[channel] ?? channel;
}
