import "server-only";

import { and, eq } from "drizzle-orm";

import { canOfferTeleconsults, telemedicineEnabled } from "@/features/telemedicine/eligibility";
import { loadTeleconsultRules } from "@/features/telemedicine/server/specialties";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

// The booking funnel's check for a video visit type (#252): only while
// telemedicine is available, only from the portal or the cabinet (the phone
// AI and Venit direct cannot hold the HG 1133 information and the consent),
// and only with a doctor who can offer Teleconsultații in a cabinet that
// turned it on. Returns the refusal in Romanian, or null when it may book.

const VIDEO_CHANNELS = new Set(["portal", "staff"]);

export async function videoBookingRefusal(input: {
  practiceId: string;
  physicianId: string;
  channel: string;
}): Promise<string | null> {
  if (!telemedicineEnabled()) return "Teleconsultațiile nu sunt disponibile încă.";
  if (!VIDEO_CHANNELS.has(input.channel)) {
    return "O teleconsultație se programează din portal sau din calendarul cabinetului.";
  }
  const [row] = await db1
    .select({
      telemedicineEnabled: practices.telemedicineEnabled,
      role: members.role,
      status: members.status,
      specialty: members.specialty,
      teleconsultEnabled: members.teleconsultEnabled,
      teleconsultTestPassedAt: members.teleconsultTestPassedAt,
    })
    .from(members)
    .innerJoin(practices, eq(practices.id, members.practiceId))
    .where(and(eq(members.id, input.physicianId), eq(members.practiceId, input.practiceId)));
  if (!row) return "Medicul nu există în acest cabinet.";
  if (!row.telemedicineEnabled) return "Cabinetul nu oferă teleconsultații.";
  if (!canOfferTeleconsults({ telemedicineEnabled: true }, row, await loadTeleconsultRules())) {
    return "Medicul nu oferă încă teleconsultații.";
  }
  return null;
}
