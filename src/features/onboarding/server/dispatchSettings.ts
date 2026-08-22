import "server-only";

import { eq } from "drizzle-orm";

import {
  DISPATCHABLE_KINDS,
  dispatchSettingsFrom,
  type DispatchChannel,
  type FormDispatchSettings,
} from "@/features/onboarding/dispatch-settings";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";

// Persistence for the form-dispatch rules, in `practices.settings` jsonb —
// the same home as triageKeywords and recallMonths, read-modify-write.
//
// This module RE-VALIDATES everything independently of the action's zod schema
// (the triageSettings.ts rule): a forged request must not be able to smuggle a
// 10-year delay, an unknown channel, or a disabled GDPR consent into settings
// just because it was well-formed JSON.

const MAX_HOURS = 720;
const MAX_TTL_DAYS = 90;

export type SaveDispatchResult =
  | { ok: true }
  | { ok: false; error: { code: "VALIDATION" | "GONE"; message: string } };

const fail = (
  code: "VALIDATION" | "GONE",
  message: string,
): SaveDispatchResult => ({ ok: false, error: { code, message } });

export async function getDispatchSettingsForContext(
  ctx: PracticeContext,
): Promise<FormDispatchSettings | null> {
  const practice = await db1.query.practices.findFirst({
    where: eq(practices.id, ctx.practiceId),
    columns: { settings: true },
  });
  if (!practice) return null;
  return dispatchSettingsFrom(practice.settings);
}

export async function saveDispatchSettingsForContext(
  ctx: PracticeContext,
  input: FormDispatchSettings,
): Promise<SaveDispatchResult> {
  const kinds: Record<string, unknown> = {};

  for (const kind of DISPATCHABLE_KINDS) {
    const rule = input.kinds?.[kind];
    if (!rule) return fail("VALIDATION", "Setări incomplete.");

    const channels = (rule.channels ?? []).filter(
      (c): c is DispatchChannel => c === "whatsapp" || c === "email",
    );
    if (channels.length === 0) {
      return fail(
        "VALIDATION",
        "Alegeți cel puțin un canal de trimitere pentru fiecare tip de formular.",
      );
    }

    for (const hours of [rule.afterRegistrationHours, rule.beforeAppointmentHours]) {
      if (!Number.isFinite(hours) || hours < 0 || hours > MAX_HOURS) {
        return fail("VALIDATION", "Intervalele trebuie să fie între 0 și 720 de ore.");
      }
    }

    // 🔴 The one setting a practice may not have. Refusing here rather than
    // silently coercing means the UI cannot present an off switch and quietly
    // have it ignored — the request itself is rejected.
    if (kind === "consent" && rule.enabled === false) {
      return fail(
        "VALIDATION",
        "Consimțămintele obligatorii nu pot fi dezactivate. Puteți schimba doar momentul și canalul.",
      );
    }

    kinds[kind] = {
      enabled: kind === "consent" ? true : Boolean(rule.enabled),
      channels: [...new Set(channels)],
      afterRegistrationHours: Math.round(rule.afterRegistrationHours),
      beforeAppointmentHours: Math.round(rule.beforeAppointmentHours),
    };
  }

  const ttl = Math.round(input.invitationTtlDays);
  if (!Number.isFinite(ttl) || ttl < 1 || ttl > MAX_TTL_DAYS) {
    return fail("VALIDATION", "Valabilitatea linkului trebuie să fie între 1 și 90 de zile.");
  }

  const practice = await db1.query.practices.findFirst({
    where: eq(practices.id, ctx.practiceId),
    columns: { settings: true },
  });
  if (!practice) return fail("GONE", "Cabinetul nu mai există.");

  const settings = {
    ...((practice.settings as Record<string, unknown>) ?? {}),
    formDispatch: { kinds, invitationTtlDays: ttl },
  };
  await db1
    .update(practices)
    .set({ settings })
    .where(eq(practices.id, ctx.practiceId));

  return { ok: true };
}
