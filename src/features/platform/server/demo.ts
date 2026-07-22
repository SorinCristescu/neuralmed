import "server-only";

import { desc, eq, sql } from "drizzle-orm";

import { notifyPlatformStaff } from "@/features/platform/server/staffNotify";
import { db1 } from "@/lib/db/tier1/client";
import { cabinetTargets, demoBookings } from "@/lib/db/tier1/schema";

// Prospect demo bookings (W5 — TASK-116). Deliberately NOT the patient
// booking engine (that one is patient/RLS-coupled): a tiny B2B request
// path — the prospect asks, the founder confirms by reply. Public-facing
// entry is capped + throttled in demoActions.ts; here is storage, target
// linkage, and the staff nudge.

export type DemoBookingInput = {
  practiceName: string;
  contactName: string;
  email: string;
  phone: string | null;
  address: string | null;
  city: string | null;
  preferredWindow: string | null;
  message: string | null;
};

export async function createDemoBooking(
  input: DemoBookingInput,
): Promise<{ id: string }> {
  // Best-effort campaign linkage: match an existing target by exact name
  // (CUI is not asked on a first-contact form — friction kills it).
  const target = await db1
    .select({ id: cabinetTargets.id })
    .from(cabinetTargets)
    .where(eq(cabinetTargets.denumire, input.practiceName.trim()))
    .limit(1);

  const [row] = await db1
    .insert(demoBookings)
    .values({
      cabinetTargetId: target[0]?.id ?? null,
      practiceName: input.practiceName.trim(),
      contactName: input.contactName.trim(),
      email: input.email.trim().toLowerCase(),
      phone: input.phone?.trim() || null,
      address: input.address?.trim() || null,
      city: input.city?.trim() || null,
      preferredWindow: input.preferredWindow?.trim() || null,
      message: input.message?.trim() || null,
    })
    .returning({ id: demoBookings.id });

  await notifyPlatformStaff({
    title: "NeuralMed HQ",
    body: "Cerere nouă de demo — vezi Campanii.",
    url: "/platform/campaigns",
  }).catch(() => ({ sent: 0 }));

  return { id: row.id };
}

// Simple flood guard for the public form: cap unprocessed requests per
// email + global per hour (no IPs stored — data minimization).
export async function demoFloodCheck(email: string): Promise<boolean> {
  const [byEmail] = (await db1.execute(sql`
    select count(*)::int as n from tier1.demo_bookings
    where email = ${email.trim().toLowerCase()}
      and created_at > now() - interval '1 day'
  `)) as unknown as { n: number }[];
  if (byEmail.n >= 3) return false;
  const [lastHour] = (await db1.execute(sql`
    select count(*)::int as n from tier1.demo_bookings
    where created_at > now() - interval '1 hour'
  `)) as unknown as { n: number }[];
  return lastHour.n < 30;
}

export type DemoBookingRow = {
  id: string;
  practiceName: string;
  contactName: string;
  email: string;
  phone: string | null;
  address: string | null;
  city: string | null;
  preferredWindow: string | null;
  message: string | null;
  status: string;
  createdAt: string;
  linkedToCampaign: boolean;
};

export async function listDemoBookings(): Promise<DemoBookingRow[]> {
  const rows = await db1
    .select()
    .from(demoBookings)
    .orderBy(desc(demoBookings.createdAt))
    .limit(200);
  return rows.map((r) => ({
    id: r.id,
    practiceName: r.practiceName,
    contactName: r.contactName,
    email: r.email,
    phone: r.phone,
    address: r.address,
    city: r.city,
    preferredWindow: r.preferredWindow,
    message: r.message,
    status: r.status,
    createdAt: r.createdAt.toISOString(),
    linkedToCampaign: r.cabinetTargetId !== null,
  }));
}

export async function setDemoBookingStatus(
  id: string,
  status: "new" | "confirmed" | "done" | "cancelled",
): Promise<void> {
  await db1.update(demoBookings).set({ status }).where(eq(demoBookings.id, id));
}
