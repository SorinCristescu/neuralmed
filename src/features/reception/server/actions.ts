"use server";

import { z } from "zod";

import type { FormDispatchSettings } from "@/features/onboarding/dispatch-settings";
import {
  getDispatchSettingsForContext,
  saveDispatchSettingsForContext,
} from "@/features/onboarding/server/dispatchSettings";

import {
  getPriceSettingsForContext,
  savePriceSettingsForContext,
} from "@/features/reception/server/priceSettings";
import {
  getTriageSettingsForContext,
  saveTriageSettingsForContext,
  type TriageSettingsView,
} from "@/features/reception/server/triageSettings";
import { canManage } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";

// Reception settings actions (TASK-083). Admin-only — urgency keywords are
// operational safety configuration.

export async function getTriageSettings(): Promise<TriageSettingsView | null> {
  const ctx = await getPracticeContext();
  if (!canManage(ctx)) return null;
  return getTriageSettingsForContext(ctx);
}

const saveSchema = z.object({
  extraKeywords: z.array(z.string().max(200)).max(200),
  removedSeeded: z.array(z.string().max(200)).max(200),
});

export async function saveTriageSettings(input: z.infer<typeof saveSchema>) {
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: { code: "VALIDATION" as const, message: "Date invalide." },
    };
  }
  const ctx = await getPracticeContext();
  if (!canManage(ctx)) {
    return {
      ok: false as const,
      error: {
        code: "FORBIDDEN" as const,
        message: "Doar administratorul modifică cuvintele-cheie de urgență.",
      },
    };
  }
  return saveTriageSettingsForContext(ctx, parsed.data);
}

// ---------------------------------------------------------------------------
// Patient-form dispatch (W9 / 0075) — WHEN and HOW forms reach the patient.
// Admin-only for the same reason as the triage keywords: it decides what the
// cabinet sends in its own name.
// ---------------------------------------------------------------------------

export async function getFormDispatchSettings(): Promise<FormDispatchSettings | null> {
  const ctx = await getPracticeContext();
  if (!canManage(ctx)) return null;
  return getDispatchSettingsForContext(ctx);
}

const dispatchRuleSchema = z.object({
  enabled: z.boolean(),
  channels: z.array(z.enum(["whatsapp", "email"])).max(2),
  afterRegistrationHours: z.number().int().min(0).max(720),
  beforeAppointmentHours: z.number().int().min(0).max(720),
});

const dispatchSchema = z.object({
  kinds: z.object({
    consent: dispatchRuleSchema,
    previsit_intake: dispatchRuleSchema,
    admin_doc: dispatchRuleSchema,
  }),
  invitationTtlDays: z.number().int().min(1).max(90),
});

export async function saveFormDispatchSettings(input: z.infer<typeof dispatchSchema>) {
  const parsed = dispatchSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: { code: "VALIDATION" as const, message: "Date invalide." },
    };
  }
  const ctx = await getPracticeContext();
  if (!canManage(ctx)) {
    return {
      ok: false as const,
      error: {
        code: "FORBIDDEN" as const,
        message: "Doar administratorul modifică trimiterea formularelor.",
      },
    };
  }
  // The domain module re-validates independently — a well-formed request is
  // not the same as a permitted one (a disabled consent is refused there).
  return saveDispatchSettingsForContext(ctx, parsed.data);
}

// ---------------------------------------------------------------------------
// Price disclosure (reception-flow audit, spec §7). Admin-only: it decides
// what the assistant is allowed to SAY about money in the cabinet's name.
// ---------------------------------------------------------------------------

export async function getPriceSettings() {
  const ctx = await getPracticeContext();
  if (!canManage(ctx)) return null;
  return getPriceSettingsForContext(ctx);
}

const priceSchema = z.object({
  priceList: z
    .array(
      z.object({
        label: z.string().max(200),
        amountRON: z.number().min(0).max(1_000_000),
      }),
    )
    .max(100),
  voicePriceDisclosure: z.boolean(),
});

export async function savePriceSettings(input: z.infer<typeof priceSchema>) {
  const parsed = priceSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: { code: "VALIDATION" as const, message: "Date invalide." },
    };
  }
  const ctx = await getPracticeContext();
  if (!canManage(ctx)) {
    return {
      ok: false as const,
      error: {
        code: "FORBIDDEN" as const,
        message: "Doar administratorul modifică lista de prețuri.",
      },
    };
  }
  return savePriceSettingsForContext(ctx, parsed.data);
}
