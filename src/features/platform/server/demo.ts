import "server-only";

import { and, count, desc, eq, gt } from "drizzle-orm";

import {
  latestDemoAccessByEmail,
  revokeOpenAccessForEmail,
  type DemoAccessSummary,
} from "@/features/demo/server/access";
import type { DemoSlot, DemoType } from "@/features/platform/demoSchema";
import { notifyPlatformStaff } from "@/features/platform/server/staffNotify";
import { db1 } from "@/lib/db/tier1/client";
import { cabinetTargets, demoRequests } from "@/lib/db/tier1/schema";
import { emitPlatformEvent } from "@/lib/platform/events";

// Prospect demo requests (W5 — TASK-116; table 0090 tier1.demo_requests).
// Deliberately NOT the patient booking engine (that one is patient/RLS-
// coupled): a tiny B2B request path — the prospect asks, the founder
// confirms by reply. Public-facing entry is capped + throttled in
// demoActions.ts; here is storage, target linkage, and the staff nudge.

export type DemoBookingInput = {
  practiceName: string;
  contactName: string;
  email: string;
  phone: string | null;
  address: string | null;
  city: string | null;
  demoType: DemoType;
  /** yyyy-mm-dd, validated by the caller. */
  preferredDates: string[];
  preferredSlots: DemoSlot[];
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
    .insert(demoRequests)
    .values({
      cabinetTargetId: target[0]?.id ?? null,
      practiceName: input.practiceName.trim(),
      contactName: input.contactName.trim(),
      email: input.email.trim().toLowerCase(),
      phone: input.phone?.trim() || null,
      address: input.address?.trim() || null,
      city: input.city?.trim() || null,
      demoType: input.demoType,
      preferredDates: [...input.preferredDates].sort(),
      preferredSlots: [...input.preferredSlots].sort(),
      message: input.message?.trim() || null,
    })
    .returning({ id: demoRequests.id });

  await emitPlatformEvent("demo.requested", { id: row.id });
  await notifyPlatformStaff({
    title: "NeuralMed HQ",
    body: "Cerere nouă de demo — vezi Campanii.",
    url: "/platform/campaigns",
  }).catch(() => ({ sent: 0 }));

  return { id: row.id };
}

// Simple flood guard for the public form: cap requests per email per day +
// global per hour (no IPs stored — data minimization).
export async function demoFloodCheck(email: string): Promise<boolean> {
  const day = new Date(Date.now() - 86_400_000);
  const hour = new Date(Date.now() - 3_600_000);
  const [byEmail] = await db1
    .select({ n: count() })
    .from(demoRequests)
    .where(and(eq(demoRequests.email, email.trim().toLowerCase()), gt(demoRequests.createdAt, day)));
  if (Number(byEmail?.n ?? 0) >= 3) return false;
  const [lastHour] = await db1
    .select({ n: count() })
    .from(demoRequests)
    .where(gt(demoRequests.createdAt, hour));
  return Number(lastHour?.n ?? 0) < 30;
}

export type DemoBookingRow = {
  id: string;
  practiceName: string;
  contactName: string;
  email: string;
  phone: string | null;
  address: string | null;
  city: string | null;
  demoType: DemoType;
  /** yyyy-mm-dd, sorted. */
  preferredDates: string[];
  preferredSlots: DemoSlot[];
  message: string | null;
  status: string;
  createdAt: string;
  linkedToCampaign: boolean;
  /** The e-mail's latest demo access, whichever request issued it. */
  access: DemoAccessSummary | null;
};

export async function listDemoBookings(limit = 200): Promise<DemoBookingRow[]> {
  const [rows, access] = await Promise.all([
    db1.select().from(demoRequests).orderBy(desc(demoRequests.createdAt)).limit(limit),
    latestDemoAccessByEmail(),
  ]);
  return rows.map((r) => ({
    id: r.id,
    practiceName: r.practiceName,
    contactName: r.contactName,
    email: r.email,
    phone: r.phone,
    address: r.address,
    city: r.city,
    demoType: r.demoType as DemoType,
    preferredDates: r.preferredDates ?? [],
    preferredSlots: (r.preferredSlots ?? []) as DemoSlot[],
    message: r.message,
    status: r.status,
    createdAt: r.createdAt.toISOString(),
    linkedToCampaign: r.cabinetTargetId !== null,
    access: access.get(r.email) ?? null,
  }));
}

export async function setDemoBookingStatus(
  id: string,
  status: "new" | "confirmed" | "done" | "cancelled",
): Promise<void> {
  const [before] = await db1
    .select({ status: demoRequests.status })
    .from(demoRequests)
    .where(eq(demoRequests.id, id))
    .limit(1);
  await db1.update(demoRequests).set({ status }).where(eq(demoRequests.id, id));
  if (before && before.status !== status) {
    await emitPlatformEvent("demo.status_changed", { id, status, previousStatus: before.status });
  }
}

// Cereri demo → the bin on a row: the request goes from the database and the
// e-mail's open demo access is revoked with it (its Clerk user too). The
// access row stays, revoked, so the 2-per-90-days limit still counts it.
export async function deleteDemoRequest(id: string): Promise<boolean> {
  const [request] = await db1
    .select({ email: demoRequests.email })
    .from(demoRequests)
    .where(eq(demoRequests.id, id))
    .limit(1);
  if (!request) return false;
  await revokeOpenAccessForEmail(request.email);
  await db1.delete(demoRequests).where(eq(demoRequests.id, id));
  return true;
}
