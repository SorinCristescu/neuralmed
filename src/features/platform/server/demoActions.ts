"use server";

import { eq } from "drizzle-orm";

import { demoAppUrl, grantProspectDemoAccess } from "@/lib/demo/access";
import { db1 } from "@/lib/db/tier1/client";
import { demoBookings } from "@/lib/db/tier1/schema";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  createDemoBooking,
  demoFloodCheck,
  listDemoBookings,
  setDemoBookingStatus,
  type DemoBookingRow,
} from "@/features/platform/server/demo";
import { CITIES, isValidRoPhone } from "@/features/platform/demoSchema";
import { platformCaps } from "@/lib/auth/platform-capabilities";
import { getPlatformContext } from "@/lib/auth/platform-context";

// Demo-booking actions (W5 — TASK-116). requestDemo is PUBLIC (the /demo
// page): defense = strict schema, a honeypot field, and the flood guard —
// no auth by design, no IPs stored. This schema re-validates the SAME rules
// the client form enforces (shared primitives in demoSchema) — a browser
// check is never a trust boundary.

const requestSchema = z.object({
  practiceName: z.string().trim().min(2).max(255),
  contactName: z.string().trim().min(2).max(160),
  email: z.email().max(255),
  phone: z.string().max(32).refine(isValidRoPhone, "phone"),
  address: z.string().trim().min(3).max(300),
  city: z.enum(CITIES),
  preferredWindow: z.string().trim().min(1).max(200),
  message: z.string().max(2000).optional(),
  // Honeypot: rendered invisibly on the form; bots fill it, humans don't.
  website: z.string().max(0).optional(),
});

export async function requestDemo(input: z.infer<typeof requestSchema>) {
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, message: "Verificați câmpurile formularului." };
  }
  if (parsed.data.website) {
    // Honeypot tripped — pretend success, store nothing.
    return { ok: true as const };
  }
  if (!(await demoFloodCheck(parsed.data.email))) {
    return {
      ok: false as const,
      message: "Prea multe cereri — reveniți mai târziu sau scrieți-ne direct.",
    };
  }
  await createDemoBooking({
    practiceName: parsed.data.practiceName,
    contactName: parsed.data.contactName,
    email: parsed.data.email,
    phone: parsed.data.phone,
    address: parsed.data.address,
    city: parsed.data.city,
    preferredWindow: parsed.data.preferredWindow,
    message: parsed.data.message ?? null,
  });
  return { ok: true as const };
}

async function requireCampaignsCap(): Promise<boolean> {
  const ctx = await getPlatformContext();
  return !!ctx && platformCaps(ctx).campaigns;
}

export async function getDemoBookings(): Promise<DemoBookingRow[] | null> {
  if (!(await requireCampaignsCap())) return null;
  return listDemoBookings();
}

const statusSchema = z.object({
  id: z.uuid(),
  status: z.enum(["new", "confirmed", "done", "cancelled"]),
});

export async function updateDemoBookingStatus(
  input: z.infer<typeof statusSchema>,
) {
  if (!(await requireCampaignsCap())) {
    return { ok: false as const, message: "Acces doar pentru marketing." };
  }
  const parsed = statusSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, message: "Date invalide." };
  await setDemoBookingStatus(parsed.data.id, parsed.data.status);
  revalidatePath("/platform/campaigns");
  return { ok: true as const };
}

const grantSchema = z.object({ id: z.uuid() });

/**
 * "Trimite acces demo" (docs/plans/cabinet-demo.md §Step 8): give the person
 * who booked a demo a temporary personal demo cabinet. A new address gets a
 * Clerk invitation e-mail; an existing account gets access at once and the
 * link is returned to share.
 */
export async function grantDemoAccessForBooking(input: z.infer<typeof grantSchema>) {
  if (!(await requireCampaignsCap())) {
    return { ok: false as const, message: "Acces doar pentru marketing." };
  }
  const parsed = grantSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, message: "Date invalide." };
  if (!demoAppUrl()) {
    return { ok: false as const, message: "Adresa aplicației demo nu este configurată (NEXT_PUBLIC_DEMO_APP_URL)." };
  }
  const [booking] = await db1
    .select({ email: demoBookings.email })
    .from(demoBookings)
    .where(eq(demoBookings.id, parsed.data.id))
    .limit(1);
  if (!booking) return { ok: false as const, message: "Cererea nu mai există." };
  try {
    const r = await grantProspectDemoAccess(booking.email);
    return { ok: true as const, ...r };
  } catch (err) {
    console.error("[demo] grant failed:", err instanceof Error ? err.message : err);
    return { ok: false as const, message: "Accesul demo nu a putut fi acordat." };
  }
}
