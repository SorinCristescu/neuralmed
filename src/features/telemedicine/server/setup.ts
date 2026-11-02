import "server-only";

import { and, asc, eq, sql } from "drizzle-orm";

import { eligibilityLabel, physicianEligibility, telemedicineEnabled } from "@/features/telemedicine/eligibility";
import {
  parseTelemedicineTexts,
  setupProgress,
  setupSteps,
  visibleInPortal,
  type SetupStep,
  type TelemedicineTexts,
} from "@/features/telemedicine/setup";
import { loadTeleconsultRules } from "@/features/telemedicine/server/specialties";
import { canManage } from "@/lib/auth/capabilities";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { memberAvailability, members, practices, specialty, visitTypes } from "@/lib/db/tier1/schema";

// Organizație › Telemedicină (docs/plans/telemedicina.md, #251): what the
// admin sees and does. Plain module (not "use server") so isolation tests call
// it with a hand-built context; setupActions.ts wraps it. Tier1 has no RLS:
// every query is scoped to ctx.practiceId here.

/** The test call arrives with the call itself (5.4, #253). */
const TEST_CALL_AVAILABLE = false;

/** Shown when the cabinet has not written its own technical-support line yet. */
const DEFAULT_SUPPORT = "Echipa NeuralMed: office@neuralmed.io";

export type Modality = "office" | "video" | "both";

/** A specialty for people: the catalogue name, else the code made readable. */
function specialtyText(name: string | null, code: string | null): string | undefined {
  if (name) return name;
  if (!code) return undefined;
  const words = code.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export type SetupDoctorRow = {
  memberId: string;
  name: string;
  specialtyName: string | null;
  eligible: boolean;
  /** Why not, in Romanian (Q-A6); null when eligible. */
  reason: string | null;
  picked: boolean;
  testPassedAt: string | null; // ISO
  hours: { id: string; weekday: number; startTime: string; endTime: string; modality: Modality }[];
};

export type TelemedicineSetup = {
  cabinetName: string;
  enabled: boolean;
  enabledAt: string | null; // ISO
  enabledByName: string | null;
  doctors: SetupDoctorRow[];
  videoTypes: { id: string; name: string; durationMin: number; priceCents: number }[];
  texts: TelemedicineTexts;
  /** What the texts start from before the admin writes them. */
  defaults: { contact: string; support: string };
  steps: SetupStep[];
  progress: { done: number; total: number };
  visible: boolean;
};

export type SetupResult = { ok: true } | { ok: false; message: string };

const FORBIDDEN: SetupResult = { ok: false, message: "Doar administratorul configurează telemedicina." };
const OFF: SetupResult = { ok: false, message: "Telemedicina nu este disponibilă încă." };

function allowed(ctx: PracticeContext): SetupResult | null {
  if (!canManage(ctx)) return FORBIDDEN;
  if (!telemedicineEnabled()) return OFF;
  return null;
}

export async function getTelemedicineSetupForContext(ctx: PracticeContext): Promise<TelemedicineSetup | null> {
  if (allowed(ctx)) return null;
  const [practice] = await db1
    .select({
      name: practices.name,
      enabled: practices.telemedicineEnabled,
      enabledAt: practices.telemedicineEnabledAt,
      enabledBy: practices.telemedicineEnabledBy,
      settings: practices.settings,
      contactPhone: practices.contactPhone,
      contactEmail: practices.contactEmail,
    })
    .from(practices)
    .where(eq(practices.id, ctx.practiceId));
  if (!practice) return null;

  const [rules, people, hours, videoTypes] = await Promise.all([
    loadTeleconsultRules(),
    db1
      .select({
        memberId: members.id,
        clerkUserId: members.clerkUserId,
        name: members.displayName,
        role: members.role,
        status: members.status,
        specialty: members.specialty,
        specialtyName: specialty.nameRo,
        picked: members.teleconsultEnabled,
        testPassedAt: members.teleconsultTestPassedAt,
      })
      .from(members)
      .leftJoin(specialty, eq(specialty.code, members.specialty))
      .where(eq(members.practiceId, ctx.practiceId))
      .orderBy(asc(members.displayName)),
    db1
      .select({
        id: memberAvailability.id,
        memberId: memberAvailability.memberId,
        weekday: memberAvailability.weekday,
        startTime: memberAvailability.startTime,
        endTime: memberAvailability.endTime,
        modality: memberAvailability.modality,
      })
      .from(memberAvailability)
      .where(eq(memberAvailability.practiceId, ctx.practiceId))
      .orderBy(asc(memberAvailability.weekday), asc(memberAvailability.startTime)),
    db1
      .select({ id: visitTypes.id, name: visitTypes.name, durationMin: visitTypes.durationMin, priceCents: visitTypes.priceCents })
      .from(visitTypes)
      .where(and(eq(visitTypes.practiceId, ctx.practiceId), eq(visitTypes.modality, "video"), eq(visitTypes.active, true)))
      .orderBy(asc(visitTypes.name)),
  ]);

  const doctors: SetupDoctorRow[] = people
    .filter((m) => m.role === "physician")
    .map((m) => {
      const e = physicianEligibility({ role: m.role, status: m.status, specialty: m.specialty }, rules);
      return {
        memberId: m.memberId,
        name: m.name,
        specialtyName: m.specialtyName,
        eligible: e.ok,
        reason: e.ok ? null : eligibilityLabel(e.reason, specialtyText(m.specialtyName, m.specialty)),
        picked: m.picked,
        testPassedAt: m.testPassedAt?.toISOString() ?? null,
        hours: hours
          .filter((h) => h.memberId === m.memberId)
          .map((h) => ({
            id: h.id,
            weekday: h.weekday,
            startTime: h.startTime.slice(0, 5),
            endTime: h.endTime.slice(0, 5),
            modality: h.modality as Modality,
          })),
      };
    });

  const texts = parseTelemedicineTexts(practice.settings);
  const input = {
    enabled: practice.enabled,
    doctors: doctors.map((d) => ({
      eligible: d.eligible,
      picked: d.picked,
      testPassed: d.testPassedAt !== null,
      hasVideoHours: d.hours.some((h) => h.modality !== "office"),
    })),
    videoTypeCount: videoTypes.length,
    textsConfirmed: texts.confirmedAt !== null,
  };
  const steps = setupSteps(input, { testCallAvailable: TEST_CALL_AVAILABLE });

  return {
    cabinetName: practice.name,
    enabled: practice.enabled,
    enabledAt: practice.enabledAt?.toISOString() ?? null,
    enabledByName: people.find((m) => m.clerkUserId === practice.enabledBy)?.name ?? null,
    doctors,
    videoTypes,
    texts,
    defaults: {
      contact: [practice.contactPhone, practice.contactEmail].filter(Boolean).join(", "),
      support: DEFAULT_SUPPORT,
    },
    steps,
    progress: setupProgress(steps),
    visible: visibleInPortal(input),
  };
}

/** The admin turns it on alone, declaring the cabinet an authorised medical unit (Q-A1). */
export async function enableTelemedicineForContext(
  ctx: PracticeContext,
  input: { declared: boolean },
): Promise<SetupResult> {
  const denied = allowed(ctx);
  if (denied) return denied;
  if (!input.declared) {
    return { ok: false, message: "Bifați declarația că cabinetul este unitate medicală autorizată." };
  }
  await db1
    .update(practices)
    .set({
      telemedicineEnabled: true,
      telemedicineEnabledAt: new Date(),
      telemedicineEnabledBy: ctx.clerkUserId ?? null,
      updatedAt: new Date(),
    })
    .where(eq(practices.id, ctx.practiceId));
  return { ok: true };
}

/** Off hides «Video» from the portal; the configuration stays for a later restart. */
export async function disableTelemedicineForContext(ctx: PracticeContext): Promise<SetupResult> {
  const denied = allowed(ctx);
  if (denied) return denied;
  await db1
    .update(practices)
    .set({ telemedicineEnabled: false, updatedAt: new Date() })
    .where(eq(practices.id, ctx.practiceId));
  return { ok: true };
}

export async function setDoctorTeleconsultForContext(
  ctx: PracticeContext,
  input: { memberId: string; picked: boolean },
): Promise<SetupResult> {
  const denied = allowed(ctx);
  if (denied) return denied;
  const [m] = await db1
    .select({ role: members.role, status: members.status, specialty: members.specialty, specialtyName: specialty.nameRo })
    .from(members)
    .leftJoin(specialty, eq(specialty.code, members.specialty))
    .where(and(eq(members.id, input.memberId), eq(members.practiceId, ctx.practiceId)));
  if (!m) return { ok: false, message: "Medicul nu există în acest cabinet." };
  if (input.picked) {
    const e = physicianEligibility(m, await loadTeleconsultRules());
    if (!e.ok) return { ok: false, message: eligibilityLabel(e.reason, specialtyText(m.specialtyName, m.specialty)) };
  }
  await db1
    .update(members)
    .set({ teleconsultEnabled: input.picked, updatedAt: new Date() })
    .where(and(eq(members.id, input.memberId), eq(members.practiceId, ctx.practiceId)));
  return { ok: true };
}

const MODALITIES: readonly Modality[] = ["office", "video", "both"];

/** One interval of a doctor's schedule: in the cabinet, video or both (Q-A3). */
export async function setIntervalModalityForContext(
  ctx: PracticeContext,
  input: { availabilityId: string; modality: Modality },
): Promise<SetupResult> {
  const denied = allowed(ctx);
  if (denied) return denied;
  if (!MODALITIES.includes(input.modality)) return { ok: false, message: "Mod necunoscut." };
  const updated = await db1
    .update(memberAvailability)
    .set({ modality: input.modality, updatedAt: new Date() })
    .where(and(eq(memberAvailability.id, input.availabilityId), eq(memberAvailability.practiceId, ctx.practiceId)))
    .returning({ id: memberAvailability.id });
  if (updated.length === 0) return { ok: false, message: "Intervalul nu există în acest cabinet." };
  return { ok: true };
}

const TEXT_MAX = 300;

/** The contact and technical-support lines of the HG 1133 information (Q-A8). */
export async function saveTelemedicineTextsForContext(
  ctx: PracticeContext,
  input: { contact: string; support: string },
): Promise<SetupResult> {
  const denied = allowed(ctx);
  if (denied) return denied;
  const contact = input.contact.trim();
  const support = input.support.trim();
  if (!contact || !support) return { ok: false, message: "Completați contactul și suportul tehnic." };
  if (contact.length > TEXT_MAX || support.length > TEXT_MAX) {
    return { ok: false, message: `Fiecare text are cel mult ${TEXT_MAX} de caractere.` };
  }
  const value = JSON.stringify({ contact, support, confirmedAt: new Date().toISOString() });
  await db1
    .update(practices)
    .set({
      settings: sql`jsonb_set(coalesce(${practices.settings}, '{}'::jsonb), '{telemedicine}', ${value}::jsonb)`,
      updatedAt: new Date(),
    })
    .where(eq(practices.id, ctx.practiceId));
  return { ok: true };
}
