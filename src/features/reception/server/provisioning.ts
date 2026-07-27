import "server-only";

import { eq } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import { cabinetTelephony } from "@/lib/db/tier1/schema";

// Per-cabinet Twilio number provisioning (brief §9).
//
// Every cabinet needs its OWN number because `To` is the only identifier
// Romanian carriers deliver reliably on a forwarded call. All numbers point
// at the SAME webhook, so per-cabinet cost is just the rental — there is no
// per-number code.
//
// Romanian Voice numbers require a completed regulatory bundle on the Twilio
// account. If none is available we surface that instead of silently buying a
// foreign prefix a patient would be charged international rates to reach.

const TWILIO_API = "https://api.twilio.com/2010-04-01";

function creds(): { sid: string; token: string; auth: string } | null {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  if (!sid || !token) return null;
  return {
    sid,
    token,
    auth: Buffer.from(`${sid}:${token}`).toString("base64"),
  };
}

function voiceWebhookUrl(): string | null {
  const base = process.env.APP_URL ?? process.env.NEXT_PUBLIC_APP_URL;
  return base ? `${base.replace(/\/$/, "")}/api/webhooks/twilio/voice` : null;
}

export type AvailableNumber = { phoneNumber: string; locality: string | null };

// Production numbers are Romanian: a patient must not pay international rates
// to reach their own cabinet, and RO local numbers need a regulatory bundle
// (local address, no PO box, ~3 business days).
//
// TWILIO_NUMBER_COUNTRY exists so that wait cannot block TESTING. A US number
// needs no bundle and is bought in seconds; you call it yourself, and the
// whole media-stream → STT → agent → TTS path is identical. Leave it unset in
// production so RO stays the default and nobody ships a foreign prefix by
// accident.
function numberCountry(): string {
  return (process.env.TWILIO_NUMBER_COUNTRY ?? "RO").toUpperCase();
}

/** Voice-capable numbers available to buy in the configured country. */
export async function listAvailableNumbers(
  fetchFn: typeof fetch = fetch,
): Promise<AvailableNumber[]> {
  const c = creds();
  if (!c) throw new Error("TWILIO_ACCOUNT_SID/AUTH_TOKEN not set");

  const url = `${TWILIO_API}/Accounts/${c.sid}/AvailablePhoneNumbers/${numberCountry()}/Local.json?VoiceEnabled=true&PageSize=20`;
  const res = await fetchFn(url, { headers: { Authorization: `Basic ${c.auth}` } });
  // Status only — a Twilio error body can carry account details.
  if (!res.ok) throw new Error(`twilio available numbers HTTP ${res.status}`);
  const json = (await res.json()) as {
    available_phone_numbers?: { phone_number?: string; locality?: string | null }[];
  };
  return (json.available_phone_numbers ?? [])
    .filter((n): n is { phone_number: string; locality: string | null } =>
      Boolean(n.phone_number),
    )
    .map((n) => ({ phoneNumber: n.phone_number, locality: n.locality ?? null }));
}

export type ProvisionResult =
  | { ok: true; phoneNumber: string; sid: string }
  | { ok: false; error: string };

/**
 * Buy a Romanian Voice number for a cabinet and point it at our single
 * shared webhook. Idempotent: a cabinet that already has a number keeps it.
 */
export async function provisionCabinetNumber(
  practiceId: string,
  opts: { phoneNumber?: string; fetchFn?: typeof fetch } = {},
): Promise<ProvisionResult> {
  const fetchFn = opts.fetchFn ?? fetch;
  const c = creds();
  if (!c) return { ok: false, error: "Twilio nu este configurat (lipsesc cheile)." };
  const webhook = voiceWebhookUrl();
  if (!webhook) {
    return { ok: false, error: "APP_URL lipsește — webhookul nu poate fi setat." };
  }

  const [existing] = await db1
    .select({ number: cabinetTelephony.twilioNumber, sid: cabinetTelephony.twilioNumberSid })
    .from(cabinetTelephony)
    .where(eq(cabinetTelephony.practiceId, practiceId))
    .limit(1);
  if (existing?.number && existing.sid) {
    // Already provisioned — never buy a second number for one cabinet.
    return { ok: true, phoneNumber: existing.number, sid: existing.sid };
  }

  let phoneNumber = opts.phoneNumber;
  if (!phoneNumber) {
    const available = await listAvailableNumbers(fetchFn);
    if (available.length === 0) {
      return {
        ok: false,
        error:
          `Nu există numere ${numberCountry()} cu Voice disponibile (pentru RO verificați bundle-ul de reglementare Twilio).`,
      };
    }
    phoneNumber = available[0].phoneNumber;
  }

  const body = new URLSearchParams({
    PhoneNumber: phoneNumber,
    VoiceUrl: webhook,
    VoiceMethod: "POST",
    FriendlyName: `NeuralMed reception ${practiceId}`,
  });
  const res = await fetchFn(`${TWILIO_API}/Accounts/${c.sid}/IncomingPhoneNumbers.json`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${c.auth}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });
  if (!res.ok) {
    return { ok: false, error: `Twilio a refuzat cumpărarea (HTTP ${res.status}).` };
  }
  const bought = (await res.json()) as { sid?: string; phone_number?: string };
  if (!bought.sid || !bought.phone_number) {
    return { ok: false, error: "Răspuns Twilio incomplet." };
  }

  await db1
    .insert(cabinetTelephony)
    .values({
      practiceId,
      twilioNumber: bought.phone_number,
      twilioNumberSid: bought.sid,
    })
    .onConflictDoUpdate({
      target: cabinetTelephony.practiceId,
      set: {
        twilioNumber: bought.phone_number,
        twilioNumberSid: bought.sid,
        updatedAt: new Date(),
      },
    });

  // Deliberately NOT enabling ai_reception_enabled here: forwarding has not
  // been verified yet, and a live number with no verified forwarding means
  // patients reach an assistant the cabinet never tested.
  return { ok: true, phoneNumber: bought.phone_number, sid: bought.sid };
}
