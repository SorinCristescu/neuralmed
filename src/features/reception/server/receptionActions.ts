"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";

import { listVoices } from "@/features/assistant/server/voiceStore";
import type { Voice } from "@/features/assistant/voices";
import { isValidRoPhone } from "@/features/platform/demoSchema";
import { receptionPhoneE164 } from "@/features/reception/phone";
import { canManage } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";

// Reception settings (Organizație → Recepție): the practice's single
// reception number and the voice its phone agent speaks in.
//
// Admin-only for writes — this is org configuration, and changing the number
// redirects every patient call and message. Reads are open to any member so
// staff can see which number patients reach them on.
//
// The ACTIVE flag is deliberately NOT settable here: only platform staff flip
// it, once the number is actually provisioned in Twilio. An admin editing the
// number resets it to pending, because the new number certainly is not
// provisioned yet.

export type ReceptionSettings = {
  phone: string; // E.164 as stored, "" when unset
  active: boolean;
  voiceId: string | null;
  canManage: boolean;
};

export async function getReceptionSettings(): Promise<ReceptionSettings | null> {
  const ctx = await getPracticeContext();
  const [row] = await db1
    .select({
      phone: practices.receptionPhone,
      active: practices.receptionPhoneActive,
      voiceId: practices.receptionVoiceId,
    })
    .from(practices)
    .where(eq(practices.id, ctx.practiceId))
    .limit(1);
  if (!row) return null;
  return {
    phone: row.phone ?? "",
    active: row.active,
    voiceId: row.voiceId,
    canManage: canManage(ctx),
  };
}

/** Voice catalog for the reception picker — any member may read it. */
export async function getReceptionVoices(): Promise<Voice[]> {
  await getPracticeContext();
  return listVoices();
}

const phoneSchema = z.object({
  phone: z
    .string()
    .trim()
    .refine(isValidRoPhone, "Număr de telefon invalid (ex.: 0722 123 456)."),
});

export async function saveReceptionPhone(
  input: z.infer<typeof phoneSchema>,
): Promise<{ ok: true; phone: string } | { ok: false; error: string }> {
  const parsed = phoneSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Date invalide." };
  }
  const ctx = await getPracticeContext();
  if (!canManage(ctx)) {
    return { ok: false, error: "Doar administratorul poate schimba numărul." };
  }
  const phone = receptionPhoneE164(parsed.data.phone);
  if (!phone) return { ok: false, error: "Număr de telefon invalid." };

  try {
    await db1
      .update(practices)
      // A changed number is by definition not yet provisioned in Twilio —
      // never inherit the old number's active state, or inbound routing
      // would point at a number nobody owns.
      .set({ receptionPhone: phone, receptionPhoneActive: false })
      .where(eq(practices.id, ctx.practiceId));
  } catch {
    // The partial unique index rejects a number already live elsewhere.
    return {
      ok: false,
      error: "Acest număr este deja folosit de alt cabinet.",
    };
  }
  return { ok: true, phone };
}

const voiceSchema = z.object({ voiceId: z.string().min(1).max(120).nullable() });

export async function saveReceptionVoice(
  input: z.infer<typeof voiceSchema>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = voiceSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Date invalide." };
  const ctx = await getPracticeContext();
  if (!canManage(ctx)) {
    return { ok: false, error: "Doar administratorul poate schimba vocea." };
  }
  try {
    await db1
      .update(practices)
      .set({ receptionVoiceId: parsed.data.voiceId })
      .where(eq(practices.id, ctx.practiceId));
  } catch {
    // FK to tier1.voices — a voice retired by platform staff between the
    // page load and the save.
    return { ok: false, error: "Vocea selectată nu mai este disponibilă." };
  }
  return { ok: true };
}
