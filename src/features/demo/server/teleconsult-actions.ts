"use server";

import { auth, clerkClient } from "@clerk/nextjs/server";
import { and, asc, eq, gt, gte, lt, ne } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import QRCode from "qrcode";

import { callWindow } from "@/features/telemedicine/call-window";
import { resetTeleconsultSession } from "@/features/telemedicine/server/session-reset";
import type { PracticeContext } from "@/lib/auth/context";
import { formatAppTime, fromAppTime } from "@/lib/datetime";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, teleconsultOutcomes } from "@/lib/db/tier1/schema";
import { demoOwnerKey, ensureDemoCabinet } from "@/lib/demo/cabinet";
import { demoEntryUrl, DEMO_PHONE_TICKET_SECONDS, teleconsultPhonePath } from "@/lib/demo/entry";
import { isDemo } from "@/lib/demo/mode";
import { DEMO_PERSONA_COOKIE } from "@/lib/demo/personas";
import { minutesOf, timeOf } from "@/lib/demo/blueprint/dates";
import { keepDemoTeleconsultOpen } from "@/lib/demo/teleconsult";

// Configurator demo › Teleconsultația, din ambele părți (#294): Dr. Ana Pop
// and Vlad Munteanu side by side, and Vlad's side on the visitor's phone.
// Demo deployment only.

export type DemoTeleconsult =
  | { ok: true; state: "open"; appointmentId: string; patientId: string }
  | { ok: true; state: "closed"; appointmentId: string }
  | { ok: true; state: "none" }
  | { ok: false; error: string };

const DEMO_ONLY = { ok: false as const, error: "Disponibil doar în cabinetul demo." };

async function ownerContext(): Promise<PracticeContext | null> {
  const owner = await demoOwnerKey();
  if (!owner) return null;
  const { practiceId, personas } = await ensureDemoCabinet(owner);
  return { practiceId, memberId: personas.owner, isAdmin: true, clinicalRole: "physician" };
}

/** Dr. Ana Pop's Teleconsultații of today, earliest first, with whether each was closed. */
async function todays(ctx: PracticeContext, now: Date) {
  const day = formatAppTime(now, "yyyy-MM-dd");
  return db1
    .select({
      id: appointments.id,
      patientRef: appointments.patientRef,
      startsAt: appointments.startsAt,
      endsAt: appointments.endsAt,
      status: appointments.status,
      outcome: teleconsultOutcomes.outcome,
    })
    .from(appointments)
    .leftJoin(teleconsultOutcomes, eq(teleconsultOutcomes.appointmentId, appointments.id))
    .where(
      and(
        eq(appointments.practiceId, ctx.practiceId),
        eq(appointments.physicianId, ctx.memberId),
        eq(appointments.modality, "video"),
        gte(appointments.startsAt, fromAppTime(`${day}T00:00:00`)),
        lt(appointments.startsAt, fromAppTime(`${day}T23:59:59.999`)),
      ),
    )
    .orderBy(asc(appointments.startsAt));
}

/**
 * Open the split screen: the cabinet side becomes Dr. Ana Pop (the
 * Teleconsultație's doctor) and her Teleconsultație of the day moves into an
 * open call, as Azi does.
 */
export async function prepareDemoTeleconsult(): Promise<DemoTeleconsult> {
  return prepare(new Date());
}

async function prepare(now: Date): Promise<DemoTeleconsult> {
  if (!isDemo()) return DEMO_ONLY;
  const ctx = await ownerContext();
  if (!ctx) return DEMO_ONLY;
  const jar = await cookies();
  jar.set(DEMO_PERSONA_COOKIE, "owner", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  await keepDemoTeleconsultOpen(ctx, now);
  const rows = await todays(ctx, now);
  const open = rows.find((r) => !r.outcome && ["booked", "confirmed"].includes(r.status) && callWindow(r, now) === "open");
  if (open) return { ok: true, state: "open", appointmentId: open.id, patientId: open.patientRef };
  // Closed, or out of the video hours: the split screen offers one now.
  const other = rows.find((r) => r.outcome) ?? rows[0];
  return other ? { ok: true, state: "closed", appointmentId: other.id } : { ok: true, state: "none" };
}

/**
 * «Pregătește o teleconsultație acum»: today's Teleconsultație of Vlad opens
 * again, its call forgotten, in a slot whose call is open now — at any hour:
 * the split screen is the visitor's sandbox (Azi keeps the video hours).
 */
export async function restartDemoTeleconsult(appointmentId: string): Promise<DemoTeleconsult> {
  if (!isDemo()) return DEMO_ONLY;
  const now = new Date();
  const ctx = await ownerContext();
  if (!ctx) return DEMO_ONLY;
  const rows = await todays(ctx, now);
  const row = rows.find((r) => r.id === appointmentId);
  if (!row) return { ok: false, error: "Teleconsultația nu a fost găsită." };
  const duration = Math.round((row.endsAt.getTime() - row.startsAt.getTime()) / 60_000);
  const day = formatAppTime(now, "yyyy-MM-dd");
  const others = await db1
    .select({ startsAt: appointments.startsAt, endsAt: appointments.endsAt })
    .from(appointments)
    .where(
      and(
        eq(appointments.physicianId, ctx.memberId),
        ne(appointments.id, row.id),
        ne(appointments.status, "cancelled"),
        lt(appointments.startsAt, fromAppTime(`${day}T23:59:59.999`)),
        gt(appointments.endsAt, fromAppTime(`${day}T00:00:00`)),
      ),
    );
  const nowMinute = minutesOf(formatAppTime(now, "HH:mm"));
  let slot: { startsAt: Date; endsAt: Date } | null = null;
  // Every 5-minute start of today whose call is open now, the latest first.
  for (let m = Math.floor((nowMinute + 10) / 5) * 5; m > nowMinute - duration - 30 && !slot; m -= 5) {
    if (m < 0 || m + duration > 24 * 60) continue;
    const startsAt = fromAppTime(`${day}T${timeOf(m)}:00`);
    const endsAt = new Date(startsAt.getTime() + duration * 60_000);
    if (!others.some((o) => o.startsAt < endsAt && o.endsAt > startsAt)) slot = { startsAt, endsAt };
  }
  if (!slot) return { ok: false, error: "Dr. Ana Pop are acum o consultație la cabinet. Încercați peste câteva minute." };
  await db1.delete(teleconsultOutcomes).where(eq(teleconsultOutcomes.appointmentId, row.id));
  await resetTeleconsultSession(row.id);
  await db1.update(appointments).set({ ...slot, status: "confirmed", updatedAt: now }).where(eq(appointments.id, row.id));
  return prepare(now);
}

/**
 * «Deschide pe telefon»: a QR to the demo's way in (/demo/intra) with a
 * short sign-in ticket for the same visitor, landing on Vlad's
 * Teleconsultație. Clerk tickets work once; this one expires in minutes.
 */
export async function demoTeleconsultPhoneLink(
  appointmentId: string,
): Promise<{ ok: true; qr: string; url: string } | { ok: false; error: string }> {
  if (!isDemo()) return DEMO_ONLY;
  const next = teleconsultPhonePath(appointmentId);
  if (!next) return { ok: false, error: "Teleconsultația nu a fost găsită." };
  const { userId, orgId } = await auth({ treatPendingAsSignedOut: false });
  if (!userId) return { ok: false, error: "Sesiunea a expirat. Intrați din nou în demo." };
  const ctx = await ownerContext();
  if (!ctx) return DEMO_ONLY;
  const [own] = await db1
    .select({ id: appointments.id })
    .from(appointments)
    .where(and(eq(appointments.id, appointmentId), eq(appointments.practiceId, ctx.practiceId)));
  if (!own) return { ok: false, error: "Teleconsultația nu a fost găsită." };
  const clerk = await clerkClient();
  const user = await clerk.users.getUser(userId);
  const prospect = (user.publicMetadata as { demoAccess?: { kind?: string } }).demoAccess?.kind === "prospect";
  const ticket = await clerk.signInTokens.createSignInToken({ userId, expiresInSeconds: DEMO_PHONE_TICKET_SECONDS });
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (!host) return { ok: false, error: "Nu am putut face codul QR." };
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const url = demoEntryUrl(`${proto}://${host}`, ticket.token, { prospect, next, organization: orgId ?? undefined });
  return { ok: true, url, qr: await QRCode.toDataURL(url, { margin: 1, width: 220 }) };
}
