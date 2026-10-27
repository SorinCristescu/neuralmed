"use server";

import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";

import { listVoices } from "@/features/assistant/server/voiceStore";
import type { Voice } from "@/features/assistant/voices";
import { isValidRoPhone } from "@/features/platform/demoSchema";
import { forwardingCodes, type ForwardingCode } from "@/features/voice/server/forwarding";
import {
  CARRIERS,
  DEFAULT_NO_ANSWER_SECONDS,
  type Carrier,
} from "@/features/reception/carriers";
import { receptionPhoneE164 } from "@/features/reception/phone";
import { canManage } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { cabinetTelephony, practices, visitTypes } from "@/lib/db/tier1/schema";
import { SELF_SERVICE_MAX_HOURS, selfServiceHours } from "@/features/reception/selfService";
import { lateToleranceMinutes } from "@/features/reception/callMessages";
import { isDemo } from "@/lib/demo/mode";

// Reception settings (Organizație → Recepție).
//
// TWO numbers, deliberately (brief Invariant #1 — we never port the
// cabinet's line):
//   * realPhone   — the cabinet's own number, stays at its carrier. The
//                   cabinet edits this; we only use it to generate the right
//                   forwarding codes.
//   * twilioNumber— the dedicated number WE provision. Read-only to the
//                   cabinet: editing it would break inbound routing, and it
//                   is meaningless unless it exists in our Twilio account.
//
// Writes are admin-only; reads are open to any member so staff can see the
// number patients reach them on.

export type ReceptionSettings = {
  realPhone: string;
  /** Live-transfer target (assistant's mobile), display form; "" = none. */
  transferPhone: string;
  twilioNumber: string | null;
  carrier: Carrier | null;
  forwardingVerified: boolean;
  aiReceptionEnabled: boolean;
  noAnswerSeconds: number;
  greetingName: string;
  voiceId: string | null;
  forwarding: ForwardingCode[];
  canManage: boolean;
  /** Demo deployment: the cabinet line is a real cabinet's setting, shown locked. */
  demo: boolean;
};

export async function getReceptionSettings(): Promise<ReceptionSettings | null> {
  const ctx = await getPracticeContext();
  const [row] = await db1
    .select()
    .from(cabinetTelephony)
    .where(eq(cabinetTelephony.practiceId, ctx.practiceId))
    .limit(1);

  const manage = canManage(ctx);
  if (!row) {
    return {
      realPhone: "",
      transferPhone: "",
      twilioNumber: null,
      carrier: null,
      forwardingVerified: false,
      aiReceptionEnabled: false,
      noAnswerSeconds: DEFAULT_NO_ANSWER_SECONDS,
      greetingName: "",
      voiceId: null,
      forwarding: [],
      canManage: manage,
      demo: isDemo(),
    };
  }
  return {
    realPhone: row.realPhone ?? "",
    transferPhone: row.transferPhone ?? "",
    twilioNumber: row.twilioNumber,
    carrier: (row.carrier as Carrier | null) ?? null,
    forwardingVerified: row.forwardingVerified,
    aiReceptionEnabled: row.aiReceptionEnabled,
    noAnswerSeconds: row.noAnswerSeconds,
    greetingName: row.greetingName ?? "",
    voiceId: row.agentVoiceId,
    // Codes are only meaningful once we actually have a number to forward
    // TO — publishing them earlier would tell the cabinet to point their
    // line at a dead end.
    forwarding: row.twilioNumber
      ? forwardingCodes(row.twilioNumber, (row.carrier as Carrier | null) ?? undefined)
      : [],
    canManage: manage,
    demo: isDemo(),
  };
}

/** Voice catalog for the reception picker — any member may read it. */
export async function getReceptionVoices(): Promise<Voice[]> {
  await getPracticeContext();
  return listVoices();
}

const settingsSchema = z.object({
  realPhone: z
    .string()
    .trim()
    .refine(isValidRoPhone, "Număr de telefon invalid (ex.: 0722 123 456)."),
  carrier: z.enum(CARRIERS).nullable(),
  greetingName: z.string().trim().min(2).max(120),
  noAnswerSeconds: z.number().int().min(5).max(120),
  transferPhone: z
    .string()
    .trim()
    .refine((v) => v === "" || isValidRoPhone(v), "Numărul pentru transfer este invalid (ex.: 0722 123 456).")
    .optional(),
});

export async function saveReceptionSettings(
  input: z.infer<typeof settingsSchema>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Date invalide." };
  }
  const ctx = await getPracticeContext();
  if (!canManage(ctx)) {
    return { ok: false, error: "Doar administratorul poate schimba setările." };
  }
  // Stored E.164 for consistency with everything else Twilio-adjacent, even
  // though we never dial it — the forwarding codes read better normalized.
  const realPhone = receptionPhoneE164(parsed.data.realPhone);
  if (!realPhone) return { ok: false, error: "Număr de telefon invalid." };
  const transferPhone =
    parsed.data.transferPhone === undefined
      ? undefined
      : parsed.data.transferPhone === ""
        ? null
        : receptionPhoneE164(parsed.data.transferPhone);

  await db1
    .insert(cabinetTelephony)
    .values({
      practiceId: ctx.practiceId,
      realPhone,
      carrier: parsed.data.carrier,
      greetingName: parsed.data.greetingName,
      noAnswerSeconds: parsed.data.noAnswerSeconds,
      ...(transferPhone !== undefined ? { transferPhone } : {}),
    })
    .onConflictDoUpdate({
      target: cabinetTelephony.practiceId,
      set: {
        realPhone,
        carrier: parsed.data.carrier,
        greetingName: parsed.data.greetingName,
        noAnswerSeconds: parsed.data.noAnswerSeconds,
        ...(transferPhone !== undefined ? { transferPhone } : {}),
        updatedAt: new Date(),
      },
    });
  return { ok: true };
}

const greetingSchema = z.object({ greetingName: z.string().trim().min(2).max(120) });

/**
 * The greeting alone — what the demo cabinet can change, since its line
 * (phone, carrier, ring time) only makes sense for a real cabinet. Never
 * touches the phone, the Twilio number or the on/off switch.
 */
export async function saveReceptionGreeting(
  input: z.infer<typeof greetingSchema>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = greetingSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Numele trebuie să aibă între 2 și 120 de caractere." };
  const ctx = await getPracticeContext();
  if (!canManage(ctx)) {
    return { ok: false, error: "Doar administratorul poate schimba setările." };
  }
  await db1
    .insert(cabinetTelephony)
    .values({ practiceId: ctx.practiceId, greetingName: parsed.data.greetingName })
    .onConflictDoUpdate({
      target: cabinetTelephony.practiceId,
      set: { greetingName: parsed.data.greetingName, updatedAt: new Date() },
    });
  return { ok: true };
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
      .insert(cabinetTelephony)
      .values({ practiceId: ctx.practiceId, agentVoiceId: parsed.data.voiceId })
      .onConflictDoUpdate({
        target: cabinetTelephony.practiceId,
        set: { agentVoiceId: parsed.data.voiceId, updatedAt: new Date() },
      });
  } catch {
    // FK to tier1.voices — a voice retired by platform staff between the
    // page load and the save.
    return { ok: false, error: "Vocea selectată nu mai este disponibilă." };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Self-service window (selfService.ts): how close to an appointment a patient
// may still move or cancel it through the assistant. Read by any member;
// changed by the administrator only.
// ---------------------------------------------------------------------------

export async function getSelfServiceWindow(): Promise<{ hours: number; canManage: boolean }> {
  const ctx = await getPracticeContext();
  const row = await db1.query.practices.findFirst({
    where: eq(practices.id, ctx.practiceId),
    columns: { settings: true },
  });
  return { hours: selfServiceHours(row?.settings), canManage: canManage(ctx) };
}

const windowSchema = z.object({
  hours: z.number().int().min(0).max(SELF_SERVICE_MAX_HOURS),
});

export async function saveSelfServiceWindow(
  input: z.infer<typeof windowSchema>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = windowSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Valoare invalidă." };
  const ctx = await getPracticeContext();
  if (!canManage(ctx)) return { ok: false, error: "Doar administratorul poate schimba setările." };
  // Merge into settings without touching the other keys (prices, triage…).
  await db1
    .update(practices)
    .set({
      settings: sql`jsonb_set(coalesce(${practices.settings}, '{}'::jsonb), '{minHoursBefore}', to_jsonb(${parsed.data.hours}::int))`,
    })
    .where(eq(practices.id, ctx.practiceId));
  return { ok: true };
}

// ---------------------------------------------------------------------------
// «Programare online» (#87): which visit types the patient portal lets a
// patient book alone. Read by any member; changed by the administrator only.
// ---------------------------------------------------------------------------

export type OnlineVisitType = { id: string; name: string; durationMin: number; online: boolean };

export async function getOnlineBooking(): Promise<{ types: OnlineVisitType[]; canManage: boolean }> {
  const ctx = await getPracticeContext();
  const rows = await db1
    .select({ id: visitTypes.id, name: visitTypes.name, durationMin: visitTypes.durationMin, online: visitTypes.onlineBooking })
    .from(visitTypes)
    .where(and(eq(visitTypes.practiceId, ctx.practiceId), eq(visitTypes.active, true)))
    .orderBy(visitTypes.name);
  return { types: rows, canManage: canManage(ctx) };
}

const onlineSchema = z.object({ id: z.uuid(), online: z.boolean() });

export async function setVisitTypeOnline(
  input: z.infer<typeof onlineSchema>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = onlineSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Valoare invalidă." };
  const ctx = await getPracticeContext();
  if (!canManage(ctx)) return { ok: false, error: "Doar administratorul poate schimba setările." };
  const [updated] = await db1
    .update(visitTypes)
    .set({ onlineBooking: parsed.data.online })
    .where(and(eq(visitTypes.id, parsed.data.id), eq(visitTypes.practiceId, ctx.practiceId)))
    .returning({ id: visitTypes.id });
  return updated ? { ok: true } : { ok: false, error: "Tipul de vizită nu a fost găsit." };
}

// ---------------------------------------------------------------------------
// Late arrivals (callMessages.ts): up to this many minutes late, the phone
// receptionist only announces it; beyond, the cabinet calls the patient back
// to decide. Read by any member; changed by the administrator only.
// ---------------------------------------------------------------------------

export async function getLateTolerance(): Promise<{ minutes: number; canManage: boolean }> {
  const ctx = await getPracticeContext();
  const row = await db1.query.practices.findFirst({
    where: eq(practices.id, ctx.practiceId),
    columns: { settings: true },
  });
  return { minutes: lateToleranceMinutes(row?.settings), canManage: canManage(ctx) };
}

const lateSchema = z.object({ minutes: z.number().int().min(1).max(120) });

export async function saveLateTolerance(
  input: z.infer<typeof lateSchema>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = lateSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Valoare invalidă." };
  const ctx = await getPracticeContext();
  if (!canManage(ctx)) return { ok: false, error: "Doar administratorul poate schimba setările." };
  await db1
    .update(practices)
    .set({
      settings: sql`jsonb_set(coalesce(${practices.settings}, '{}'::jsonb), '{lateToleranceMinutes}', to_jsonb(${parsed.data.minutes}::int))`,
    })
    .where(eq(practices.id, ctx.practiceId));
  return { ok: true };
}
