"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  extendDemoAccessOnConfirm,
  issueDemoAccess,
  revokeDemoAccess,
  type IssueResult,
} from "@/features/demo/server/access";
import {
  createDemoBooking,
  deleteDemoRequest,
  demoFloodCheck,
  listDemoBookings,
  setDemoBookingStatus,
  type DemoBookingRow,
} from "@/features/platform/server/demo";
import {
  CITIES,
  DEMO_SLOTS,
  DEMO_TYPES,
  demoChoiceIssue,
  isValidRoPhone,
  MAX_DEMO_DATES,
  todayBucharest,
} from "@/features/platform/demoSchema";
import { platformCaps } from "@/lib/auth/platform-capabilities";
import { getPlatformContext } from "@/lib/auth/platform-context";
import { logPlatformAction } from "@/lib/db/audit/log";
import { isDemo } from "@/lib/demo/mode";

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
  city: z.enum(CITIES),
  demoType: z.enum(DEMO_TYPES),
  // Which of these the type requires is checked by demoChoiceIssue.
  address: z.string().trim().max(300).optional(),
  preferredDates: z.array(z.string().max(10)).max(MAX_DEMO_DATES).optional(),
  preferredSlots: z.array(z.enum(DEMO_SLOTS)).max(DEMO_SLOTS.length).optional(),
  message: z.string().max(2000).optional(),
  // Honeypot: rendered invisibly on the form; bots fill it, humans don't.
  website: z.string().max(0).optional(),
});

// The demo deployment's database is not the real one: a request stored there
// reaches nobody. /contact redirects to the real site; this is the backstop.
const DEMO_SITE_REFUSAL =
  "Cererea se trimite de pe neuralmed.io. Deschideți neuralmed.io/contact și trimiteți-o de acolo.";

export async function requestDemo(input: z.infer<typeof requestSchema>) {
  if (isDemo()) return { ok: false as const, message: DEMO_SITE_REFUSAL };
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, message: "Verificați câmpurile formularului." };
  }
  const { demoType } = parsed.data;
  // Fields the chosen type does not use are dropped, not stored.
  const choice = {
    demoType,
    city: parsed.data.city,
    address: demoType === "onsite" ? (parsed.data.address ?? "") : "",
    preferredDates: demoType === "link" ? [] : (parsed.data.preferredDates ?? []),
    preferredSlots: demoType === "online" ? (parsed.data.preferredSlots ?? []) : [],
  };
  const issue = demoChoiceIssue(choice, todayBucharest());
  if (issue) return { ok: false as const, message: issue.message };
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
    address: choice.address || null,
    city: parsed.data.city,
    demoType,
    preferredDates: choice.preferredDates,
    preferredSlots: choice.preferredSlots,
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
  // A confirmed meeting keeps the prospect's demo access until the meeting
  // day + 14 days (acces-demo-prospecti.md rule 4). Best-effort.
  if (parsed.data.status === "confirmed") {
    await extendDemoAccessOnConfirm(parsed.data.id).catch((err) =>
      console.error("[demo-access] extend failed:", err instanceof Error ? err.message : err),
    );
  }
  revalidatePath("/platform/campaigns");
  return { ok: true as const };
}

// "Trimite acces demo", in Campanii and in Baze de date → Cereri demo:
// issue the e-mail's access, or re-send the open one
// (docs/plans/demo-lansare-si-linkuri.md). The link comes back so the team
// can copy it when e-mail is not configured.
//
// `override`: the e-mail already had 2 accesses in 90 days and a person
// decided to give one more («Trimite oricum»). That decision is audited.
export async function sendDemoAccess(input: { requestId: string; override?: boolean }): Promise<IssueResult> {
  const ctx = await getPlatformContext();
  if (!ctx || !platformCaps(ctx).campaigns) return { ok: false, message: "Acces doar pentru marketing." };
  const parsed = z.object({ requestId: z.uuid(), override: z.boolean().optional() }).safeParse(input);
  if (!parsed.success) return { ok: false, message: "Date invalide." };
  try {
    const override = parsed.data.override === true;
    const result = await issueDemoAccess(parsed.data.requestId, new Date(), undefined, { override });
    if (override && result.ok && result.kind === "new") {
      await logPlatformAction({
        actorClerkId: ctx.clerkUserId,
        action: "demo_access.confirm",
        resourceType: "demo_request",
        resourceId: parsed.data.requestId,
      });
    }
    revalidatePath("/platform/databases");
    revalidatePath("/platform/campaigns");
    return result;
  } catch (err) {
    console.error("[demo-access] issue failed:", err instanceof Error ? err.message : err);
    return { ok: false, message: "Accesul demo nu a putut fi emis." };
  }
}

// Cereri demo → "Dezactivează linkul de acces": spam, or a prospect who must
// lose access now. Ends the access and its Clerk user.
export async function revokeDemoAccessAction(input: { accessId: string }) {
  if (!(await requireCampaignsCap())) {
    return { ok: false as const, message: "Acces doar pentru marketing." };
  }
  const parsed = z.object({ accessId: z.uuid() }).safeParse(input);
  if (!parsed.success) return { ok: false as const, message: "Date invalide." };
  const revoked = await revokeDemoAccess(parsed.data.accessId);
  revalidatePath("/platform/databases");
  return revoked ? { ok: true as const } : { ok: false as const, message: "Accesul era deja oprit." };
}

// Cereri demo → the bin on a row (after a confirmation): deletes the request
// and turns off the e-mail's access link.
export async function deleteDemoRequestAction(input: { id: string }) {
  if (!(await requireCampaignsCap())) {
    return { ok: false as const, message: "Acces doar pentru marketing." };
  }
  const parsed = z.object({ id: z.uuid() }).safeParse(input);
  if (!parsed.success) return { ok: false as const, message: "Date invalide." };
  const deleted = await deleteDemoRequest(parsed.data.id);
  revalidatePath("/platform/databases");
  revalidatePath("/platform/campaigns");
  return deleted ? { ok: true as const } : { ok: false as const, message: "Cererea nu mai există." };
}
