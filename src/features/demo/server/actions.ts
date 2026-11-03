"use server";

import { cookies } from "next/headers";
import { z } from "zod";

import { demoOwnerKey, getDemoPracticeContext, retireDemoCabinet } from "@/lib/demo/cabinet";
import { isDemo } from "@/lib/demo/mode";
import { receptionPhoneE164 } from "@/features/reception/phone";
import { and, eq } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";
import { readDemoPhones } from "@/lib/demo/identity";
import {
  DEMO_PATIENT,
  DEMO_PERSONA_BACK_COOKIE,
  DEMO_PERSONA_COOKIE,
  DEMO_PHONE_COOKIE,
  isDemoPatientKey,
  personaByKey,
  splitPersonaName,
  type DemoVisitorPersona,
} from "@/lib/demo/personas";
import { recordingsFor } from "@/lib/demo/recordings";
import { DEMO_BLUEPRINT_PREFIX, DEMO_BUCKET } from "@/lib/demo/storage";
import { storageAdmin } from "@/lib/storage/client";
import QRCode from "qrcode";
import { SCRIBE_CASES } from "@/lib/demo/blueprint";

// Demo cabinet controls (docs/plans/cabinet-demo.md §Step 4–5). Every action
// refuses outside the demo deployment.

const personaSchema = z.enum(["owner", "doctor", "assistant", "reception", "admin", "patient"]);

const PERSONA_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: 60 * 60 * 24 * 30,
};

/** A cabinet persona, or the Pacient (#95): the visitor goes to the portal then. */
export async function switchDemoPersona(persona: DemoVisitorPersona) {
  if (!isDemo()) return { ok: false as const, error: "Disponibil doar în cabinetul demo." };
  const parsed = personaSchema.safeParse(persona);
  if (!parsed.success) return { ok: false as const, error: "Rol necunoscut." };
  const jar = await cookies();
  // Remember the cabinet persona, for «Înapoi la cabinet» in the portal.
  const current = jar.get(DEMO_PERSONA_COOKIE)?.value;
  if (isDemoPatientKey(parsed.data) && !isDemoPatientKey(current)) {
    jar.set(DEMO_PERSONA_BACK_COOKIE, personaByKey(current).key, PERSONA_COOKIE_OPTIONS);
  }
  jar.set(DEMO_PERSONA_COOKIE, parsed.data, PERSONA_COOKIE_OPTIONS);
  return { ok: true as const };
}

/** «Înapoi la cabinet» from the portal: the cabinet persona the visitor came from. */
export async function leaveDemoPatient() {
  if (!isDemo()) return { ok: false as const, error: "Disponibil doar în cabinetul demo." };
  const jar = await cookies();
  jar.set(DEMO_PERSONA_COOKIE, personaByKey(jar.get(DEMO_PERSONA_BACK_COOKIE)?.value).key, PERSONA_COOKIE_OPTIONS);
  return { ok: true as const };
}

const profileSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().max(80),
  phone: z.string().trim().max(32).optional(),
});

/** Profil in the demo: edits the active persona, never the real account. */
export async function updateDemoProfile(input: z.infer<typeof profileSchema>) {
  if (!isDemo()) return { ok: false as const, error: "Disponibil doar în cabinetul demo." };
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: "Date invalide." };
  const ctx = await getDemoPracticeContext();
  const jar = await cookies();
  const persona = personaByKey(jar.get(DEMO_PERSONA_COOKIE)?.value);
  const { title } = splitPersonaName(persona.displayName);
  const displayName = [title, parsed.data.firstName, parsed.data.lastName].filter(Boolean).join(" ");
  await db1
    .update(members)
    .set({ displayName })
    .where(and(eq(members.id, ctx.memberId), eq(members.practiceId, ctx.practiceId)));
  if (parsed.data.phone !== undefined) {
    const phones = readDemoPhones(jar.get(DEMO_PHONE_COOKIE)?.value);
    phones[persona.key] = parsed.data.phone;
    jar.set(DEMO_PHONE_COOKIE, JSON.stringify(phones), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
  }
  return { ok: true as const };
}

/** Organizație in the demo: renames the demo cabinet, never the Clerk org. */
export async function renameDemoCabinet(name: string) {
  if (!isDemo()) return { ok: false as const, error: "Disponibil doar în cabinetul demo." };
  const clean = z.string().trim().min(1).max(120).safeParse(name);
  if (!clean.success) return { ok: false as const, error: "Numele cabinetului este obligatoriu." };
  const ctx = await getDemoPracticeContext();
  if (!ctx.isAdmin) return { ok: false as const, error: "Doar administratorul poate redenumi cabinetul." };
  await db1.update(practices).set({ name: clean.data }).where(eq(practices.id, ctx.practiceId));
  return { ok: true as const };
}

/** "Resetează acum": a fresh cabinet on the next request. */
export async function resetDemoCabinet() {
  if (!isDemo()) return { ok: false as const, error: "Disponibil doar în cabinetul demo." };
  const owner = await demoOwnerKey();
  if (!owner) return { ok: false as const, error: "Nu aveți acces la un cabinet demo." };
  const ctx = await getDemoPracticeContext();
  await retireDemoCabinet(ctx.practiceId, owner.key);
  const jar = await cookies();
  jar.delete(DEMO_PERSONA_COOKIE);
  return { ok: true as const };
}

export type DemoPanelData = {
  cabinetName: string;
  active: DemoVisitorPersona;
  recordings: {
    slug: string;
    title: string;
    doctor: string;
    patient: string | null;
    url: string | null;
    qr: string | null;
  }[];
};

/** The Demo page: personas, recordings (signed links + QR codes). */
export async function getDemoPanel(): Promise<DemoPanelData | null> {
  if (!isDemo()) return null;
  const owner = await demoOwnerKey();
  if (!owner) return null;
  const jar = await cookies();
  const cookie = jar.get(DEMO_PERSONA_COOKIE)?.value;
  if (isDemoPatientKey(cookie)) return { cabinetName: owner.label, active: DEMO_PATIENT.key, recordings: [] };
  const active = personaByKey(cookie).key;
  // The scribe is a doctor's tool: recordings only for a doctor persona.
  const ctx = await getDemoPracticeContext();
  if (ctx.clinicalRole !== "physician") {
    return { cabinetName: owner.label, active, recordings: [] };
  }
  const scribeCases = await loadScribeCases();
  const recordings = await Promise.all(
    recordingsFor(active).map(async (r) => {
      const { data } = await storageAdmin.storage
        .from(DEMO_BUCKET)
        .createSignedUrl(`${DEMO_BLUEPRINT_PREFIX}/audio/${r.file}.mp3`, 60 * 60, {
          download: `${r.file}.mp3`,
        });
      const url = data?.signedUrl ?? null;
      return {
        slug: r.slug,
        title: r.title,
        doctor: personaByKey(r.persona).displayName,
        patient: scribeCases.find((c) => c.script === r.file)?.patientName ?? null,
        url,
        qr: url ? await QRCode.toDataURL(url, { margin: 1, width: 180 }) : null,
      };
    }),
  );
  return { cabinetName: owner.label, active, recordings };
}

/** Patient names of the scribe cases, from the blueprint. */
async function loadScribeCases(): Promise<{ script: string; patientName: string }[]> {
  return SCRIBE_CASES.map((c) => ({
    script: c.script.replace(/\.md$/, "").replace(/^.*\//, ""),
    patientName: c.fullName,
  }));
}

// ------------------------------------------------- demo phone reception ---
// One shared Twilio number answers every demo cabinet; a call reaches THIS
// cabinet when it comes from the phone stored here (docs/plans/
// demo-receptie-vocala.md). Prospects start with the phone from their demo
// request; anyone can change it to the phone they will call from.

export type DemoCallSetup = { receptionNumber: string; callerPhone: string | null };

/** Null outside the demo or when the demo has no reception number. */
export async function getDemoCallSetup(): Promise<DemoCallSetup | null> {
  const receptionNumber = process.env.DEMO_RECEPTION_NUMBER?.trim();
  if (!isDemo() || !receptionNumber) return null;
  const ctx = await getDemoPracticeContext();
  const [row] = await db1
    .select({ phone: practices.demoCallerPhone })
    .from(practices)
    .where(eq(practices.id, ctx.practiceId))
    .limit(1);
  return { receptionNumber, callerPhone: row?.phone ?? null };
}

export async function setDemoCallerPhone(input: string) {
  if (!isDemo()) return { ok: false as const, error: "Disponibil doar în cabinetul demo." };
  const phone = receptionPhoneE164(input);
  if (!phone) return { ok: false as const, error: "Introduceți un număr de telefon românesc valid." };
  const ctx = await getDemoPracticeContext();
  await db1
    .update(practices)
    .set({ demoCallerPhone: phone, demoCallerPhoneAt: new Date() })
    .where(eq(practices.id, ctx.practiceId));
  return { ok: true as const, callerPhone: phone };
}
