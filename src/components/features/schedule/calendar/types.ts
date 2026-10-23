import type {
  AppointmentChannel,
  AppointmentStatus,
  CalendarAppointment,
  CalendarPhysician,
  CalendarVisitType,
  CancelledAppointment,
} from "@/features/schedule/server/appointments";

// Staff calendar types (TASK-048) — the big-calendar architecture
// (github.com/lramos33/big-calendar) mapped onto our domain: events are
// appointments, users are physicians, colors derive from appointment status.

export type TCalendarView = "day" | "week" | "month" | "year" | "agenda";
export type TBadgeVariant = "dot" | "colored" | "mixed";
// Keyed by JS getDay() (0 = Sunday) — display shading only; the REAL
// bookable hours come from member_availability via the slot engine.
export type TWorkingHours = { [key: number]: { from: number; to: number } };
export type TVisibleHours = { from: number; to: number };

export type TEventColor = "indigo" | "teal" | "amber" | "gray" | "red";

export const STATUS_COLOR: Record<AppointmentStatus, TEventColor> = {
  booked: "indigo",
  confirmed: "teal",
  completed: "gray",
  no_show: "amber",
  cancelled: "red", // never rendered — cancelled is filtered out server-side
};

export const STATUS_LABEL_RO: Record<AppointmentStatus, string> = {
  booked: "Programat",
  confirmed: "Confirmat",
  completed: "Finalizat",
  no_show: "Neprezentat",
  cancelled: "Anulat",
};

export const CHANNEL_LABEL_RO: Record<AppointmentChannel, string> = {
  whatsapp: "WhatsApp",
  phone_ai: "Telefon (AI)",
  staff: "Recepție",
  portal: "Portal",
  direct: "Venit direct",
};

export type { AppointmentChannel, AppointmentStatus };
export type {
  CalendarAppointment,
  CalendarPhysician,
  CalendarVisitType,
  CancelledAppointment,
};

export interface ICalendarCell {
  day: number;
  currentMonth: boolean;
  date: Date;
}
