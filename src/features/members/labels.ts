// The text Organizație › Membri shows for a member (#178), and the day ↔
// instant mapping of a temporary admin grant. A grant „până la 12.11.2026”
// lasts through that whole day in Romania: it ends at the next midnight.

import { addAppDays, appDayKey, appDayStart } from "@/lib/datetime";
import { specialtyLabel } from "@/features/onboarding/specialties";

const ROLE_TEXT: Record<string, string> = {
  physician: "Medic",
  assistant: "Asistent",
  receptionist: "Recepționer",
};

/** „Medic · Cardiologie”, „Asistent”, „—”. */
export function clinicalRoleText(role: string, specialty: string | null): string {
  const base = ROLE_TEXT[role];
  if (!base) return "—";
  return role === "physician" && specialty ? `${base} · ${specialtyLabel(specialty)}` : base;
}

/** The instant a grant chosen „până la” `dayKey` ends. */
export function adminUntilFromDay(dayKey: string): Date {
  return appDayStart(addAppDays(dayKey, 1));
}

/** The last day of a grant ending at `until`, "2026-11-12". */
export function adminLastDay(until: Date | string): string {
  return appDayKey(new Date(new Date(until).getTime() - 1));
}

/** „Da”, „Până la 12.11.2026”, „—”. */
export function adminText(isAdmin: boolean, adminUntil: string | null): string {
  if (!isAdmin) return "—";
  if (!adminUntil) return "Da";
  const [y, m, d] = adminLastDay(adminUntil).split("-");
  return `Până la ${d}.${m}.${y}`;
}
