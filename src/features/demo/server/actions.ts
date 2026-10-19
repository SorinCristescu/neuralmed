"use server";

import { cookies } from "next/headers";
import { z } from "zod";

import { demoOwnerKey, getDemoPracticeContext, retireDemoCabinet } from "@/lib/demo/cabinet";
import { isDemo } from "@/lib/demo/mode";
import { DEMO_PERSONA_COOKIE, personaByKey, type DemoPersonaKey } from "@/lib/demo/personas";
import { DEMO_RECORDINGS } from "@/lib/demo/recordings";
import { DEMO_BLUEPRINT_PREFIX, DEMO_BUCKET } from "@/lib/demo/storage";
import { storageAdmin } from "@/lib/storage/client";
import QRCode from "qrcode";
import { SCRIBE_CASES } from "@/lib/demo/blueprint";

// Demo cabinet controls (docs/plans/cabinet-demo.md §Step 4–5). Every action
// refuses outside the demo deployment.

const personaSchema = z.enum(["owner", "doctor", "assistant", "reception"]);

export async function switchDemoPersona(persona: DemoPersonaKey) {
  if (!isDemo()) return { ok: false as const, error: "Disponibil doar în cabinetul demo." };
  const parsed = personaSchema.safeParse(persona);
  if (!parsed.success) return { ok: false as const, error: "Rol necunoscut." };
  const jar = await cookies();
  jar.set(DEMO_PERSONA_COOKIE, parsed.data, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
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
  active: DemoPersonaKey;
  recordings: {
    slug: string;
    title: string;
    doctor: string;
    patient: string | null;
    url: string | null;
    qr: string | null;
  }[];
};

/** Organizație → Demo: personas, recordings (signed links + QR codes). */
export async function getDemoPanel(): Promise<DemoPanelData | null> {
  if (!isDemo()) return null;
  const owner = await demoOwnerKey();
  if (!owner) return null;
  const jar = await cookies();
  const active = personaByKey(jar.get(DEMO_PERSONA_COOKIE)?.value).key;
  const scribeCases = await loadScribeCases();
  const recordings = await Promise.all(
    DEMO_RECORDINGS.map(async (r) => {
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
