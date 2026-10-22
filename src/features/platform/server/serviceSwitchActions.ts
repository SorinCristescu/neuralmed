"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { platformCaps } from "@/lib/auth/platform-capabilities";
import { getPlatformContext } from "@/lib/auth/platform-context";
import { logPlatformAction } from "@/lib/db/audit/log";
import { db1 } from "@/lib/db/tier1/client";
import { platformServiceSwitch, practices } from "@/lib/db/tier1/schema";

// Platform → Clienți: the Voce / WhatsApp switches (0103). They decide what a
// cabinet may spend on Twilio, so only superAdmin flips them (the same
// `databases` capability that guards number provisioning); everyone who can
// see the list sees their state.

const SERVICES = ["voice", "whatsapp"] as const;

const clientSchema = z.object({
  practiceId: z.uuid(),
  service: z.enum(SERVICES),
  enabled: z.boolean(),
});
const demoSchema = z.object({ service: z.enum(SERVICES), enabled: z.boolean() });

type Result = { ok: true } | { ok: false; message: string };

async function superAdmin(): Promise<string | null> {
  const ctx = await getPlatformContext();
  return ctx && platformCaps(ctx).databases ? ctx.clerkUserId : null;
}

function columnFor(service: (typeof SERVICES)[number], enabled: boolean) {
  return service === "voice" ? { voiceEnabled: enabled } : { whatsappEnabled: enabled };
}

/** One client's Voce or WhatsApp switch. */
export async function setClientService(input: z.infer<typeof clientSchema>): Promise<Result> {
  const actor = await superAdmin();
  if (!actor) return { ok: false, message: "Doar superAdmin poate porni sau opri serviciile Twilio." };
  const parsed = clientSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Date invalide." };
  const { practiceId, service, enabled } = parsed.data;

  const updated = await db1
    .update(practices)
    .set({ ...columnFor(service, enabled), updatedAt: new Date() })
    .where(eq(practices.id, practiceId))
    .returning({ id: practices.id });
  if (updated.length === 0) return { ok: false, message: "Clientul nu există." };

  await logPlatformAction({
    actorClerkId: actor,
    action: `practice_${service}_service.write`,
    resourceType: "practice",
    resourceId: practiceId,
  });
  revalidatePath("/platform/clients");
  return { ok: true };
}

/** The demo deployment's Voce or WhatsApp switch (one for all demo cabinets). */
export async function setDemoService(input: z.infer<typeof demoSchema>): Promise<Result> {
  const actor = await superAdmin();
  if (!actor) return { ok: false, message: "Doar superAdmin poate porni sau opri serviciile Twilio." };
  const parsed = demoSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Date invalide." };
  const { service, enabled } = parsed.data;

  await db1
    .insert(platformServiceSwitch)
    .values({ scope: "demo", ...columnFor(service, enabled), updatedBy: actor })
    .onConflictDoUpdate({
      target: platformServiceSwitch.scope,
      set: { ...columnFor(service, enabled), updatedBy: actor, updatedAt: new Date() },
    });

  await logPlatformAction({
    actorClerkId: actor,
    action: `demo_${service}_service.write`,
    // audit.platform_log.resource_id is a UUID; the demo row has none, so the
    // scope travels in the resource type instead.
    resourceType: "platform_service_switch:demo",
  });
  revalidatePath("/platform/clients");
  return { ok: true };
}
