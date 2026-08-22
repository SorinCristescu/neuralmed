"use server";

import { sql } from "drizzle-orm";

import { newsletterSchema, type NewsletterInput } from "@/features/platform/newsletterSchema";
import { db1 } from "@/lib/db/tier1/client";
import { newsletterSubscribers } from "@/lib/db/tier1/schema";

// PUBLIC action (the /contact page): defense = strict schema, honeypot, a
// per-hour global cap — no auth by design, no IPs stored. Re-subscribing an
// existing address is a silent success (and clears a prior opt-out).
export async function subscribeNewsletter(input: NewsletterInput) {
  const parsed = newsletterSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, message: "Verificați adresa de email." };
  }
  if (parsed.data.website) return { ok: true as const }; // honeypot tripped

  const [lastHour] = (await db1.execute(sql`
    select count(*)::int as n from tier1.newsletter_subscribers
    where created_at > now() - interval '1 hour'
  `)) as unknown as { n: number }[];
  if (lastHour.n >= 60) {
    return { ok: false as const, message: "Prea multe cereri — reveniți mai târziu." };
  }

  await db1
    .insert(newsletterSubscribers)
    .values({ email: parsed.data.email.trim().toLowerCase(), lang: parsed.data.lang })
    .onConflictDoUpdate({
      target: newsletterSubscribers.email,
      set: { unsubscribedAt: null, lang: parsed.data.lang },
    });
  return { ok: true as const };
}
