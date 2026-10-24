import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { and, eq } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import { appointmentActionKeys, appointments } from "@/lib/db/tier1/schema";

// Cheile de acces ale Programării (ticket #71, 0115). The link in a
// Programare's e-mail is `<APP_URL>/programare/<key>`; the key is
// `<practiceId>.<secret>`, after the form access keys (0102), and only its
// SHA-256 is stored: the plaintext exists only in the e-mail. Each e-mail
// mints its own key, so a newer e-mail never kills the link of an older one.
// The page that reads a key is action-link.ts.

export const hashAppointmentKey = (key: string) => createHash("sha256").update(key).digest("hex");

/** The path of the page a key opens; the e-mail prefixes APP_URL. */
export const appointmentPagePath = (key: string) => `/programare/${key}`;

/**
 * A new key for a Programare, returned in the clear exactly once (for the
 * e-mail being sent), or null when the Programare is not this Cabinet's.
 */
export async function mintAppointmentKey(input: { practiceId: string; appointmentId: string }): Promise<string | null> {
  const [appt] = await db1
    .select({ id: appointments.id })
    .from(appointments)
    .where(and(eq(appointments.id, input.appointmentId), eq(appointments.practiceId, input.practiceId)));
  if (!appt) return null;
  const key = `${input.practiceId}.${randomBytes(32).toString("base64url")}`;
  await db1.insert(appointmentActionKeys).values({
    practiceId: input.practiceId,
    appointmentId: input.appointmentId,
    keyHash: hashAppointmentKey(key),
  });
  return key;
}
