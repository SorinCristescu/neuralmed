"use server";

import { count, gt } from "drizzle-orm";

import { newsletterSchema, type NewsletterInput } from "@/features/platform/newsletterSchema";
import { db1 } from "@/lib/db/tier1/client";
import { newsletters } from "@/lib/db/tier1/schema";
import { isDemo } from "@/lib/demo/mode";
import { emitPlatformEvent } from "@/lib/platform/events";

// PUBLIC action (the /contact newsletter form) → tier1.newsletters (0088).
// Defense = strict schema, honeypot, a per-hour global cap — no auth by
// design, no IPs stored. Re-subscribing an existing address is a silent
// success (and clears a prior opt-out).
export async function subscribeNewsletter(input: NewsletterInput) {
  // Demo deployment: its database is not the real list (see demoActions.ts).
  if (isDemo()) {
    return { ok: false as const, message: "Abonarea se face pe neuralmed.io/contact." };
  }
  const parsed = newsletterSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, message: "Verificați adresa de email." };
  }
  if (parsed.data.website) return { ok: true as const }; // honeypot tripped

  const [lastHour] = await db1
    .select({ n: count() })
    .from(newsletters)
    .where(gt(newsletters.createdAt, new Date(Date.now() - 3_600_000)));
  if (Number(lastHour?.n ?? 0) >= 60) {
    return { ok: false as const, message: "Prea multe cereri — reveniți mai târziu." };
  }

  const [row] = await db1
    .insert(newsletters)
    .values({ email: parsed.data.email.trim().toLowerCase(), lang: parsed.data.lang, source: "contact" })
    .onConflictDoUpdate({
      target: newsletters.email,
      set: { unsubscribedAt: null, lang: parsed.data.lang },
    })
    .returning({ id: newsletters.id });
  if (row) await emitPlatformEvent("newsletter.subscribed", { id: row.id });
  return { ok: true as const };
}
