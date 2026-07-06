"use server";

import { auth, clerkClient } from "@clerk/nextjs/server";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { SPECIALTY_VALUES } from "@/features/onboarding/specialties";
import {
  canAdvance,
  ONBOARDING_STATES,
  type OnboardingState,
} from "@/features/onboarding/steps";
import { getPracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

// Onboarding wizard server actions (TASK-025, FR-001, PRD § API —
// onboarding.*). Per the API philosophy: Zod-validate → resolve member →
// authorize → execute; { ok, data } | { ok:false, error:{ code, message } }.
// Wizard mutations are business administration: they demand the Clerk
// org:owner/org:admin role, not just membership.

export type OnboardingErrorCode = "FORBIDDEN" | "VALIDATION" | "CONFLICT" | "GONE";
export type OnboardingFailure = {
  ok: false;
  error: { code: OnboardingErrorCode; message: string };
};

function fail(code: OnboardingErrorCode, message: string): OnboardingFailure {
  return { ok: false, error: { code, message } };
}

const MANAGE_ROLES = new Set(["org:owner", "org:admin"]);

async function requireOwner() {
  const [{ orgId, orgRole }, ctx] = await Promise.all([
    auth(),
    getPracticeContext(),
  ]);
  if (!orgId || !MANAGE_ROLES.has(orgRole ?? "")) {
    return { ctx: null, orgId: null } as const;
  }
  return { ctx, orgId } as const;
}

// onboarding.get — current wizard state + team snapshot for the page.
export async function getOnboarding() {
  const ctx = await getPracticeContext();
  const practice = await db1.query.practices.findFirst({
    where: eq(practices.id, ctx.practiceId),
  });
  if (!practice) return fail("GONE", "Cabinetul nu există.");

  const team = await db1.query.members.findMany({
    where: eq(members.practiceId, ctx.practiceId),
    orderBy: members.createdAt,
  });

  return {
    ok: true as const,
    data: {
      state: practice.onboardingState as OnboardingState,
      practice: { name: practice.name, specialty: practice.specialty },
      team: team.map((m) => ({
        id: m.id,
        displayName: m.displayName,
        role: m.role,
        specialty: m.specialty,
      })),
      physicianCount: team.filter((m) => m.role === "physician").length,
    },
  };
}

// Account step: practice profile (name + primary specialty), then → team.
const accountSchema = z.object({
  name: z.string().trim().min(2, "Numele cabinetului este obligatoriu.").max(255),
  specialty: z.enum(SPECIALTY_VALUES),
});

export async function saveAccountStep(params: z.infer<typeof accountSchema>) {
  const parsed = accountSchema.safeParse(params);
  if (!parsed.success) {
    return fail("VALIDATION", parsed.error.issues[0]?.message ?? "Date invalide.");
  }
  const { ctx, orgId } = await requireOwner();
  if (!ctx) return fail("FORBIDDEN", "Doar administratorul configurează cabinetul.");

  await db1
    .update(practices)
    .set({ name: parsed.data.name, specialty: parsed.data.specialty })
    .where(eq(practices.id, ctx.practiceId));

  // The owner is a treating physician (admin+physician composite): the
  // practice's primary specialty is their default until they change it.
  await db1
    .update(members)
    .set({ specialty: parsed.data.specialty })
    .where(eq(members.id, ctx.memberId));

  // Keep the Clerk org name in sync (it is the identity source of truth).
  try {
    const clerk = await clerkClient();
    await clerk.organizations.updateOrganization(orgId, {
      name: parsed.data.name,
    });
  } catch {
    // Cosmetic sync — tier1 already holds the truth for the app.
  }

  return advanceOnboarding({ to: "team" });
}

// onboarding.inviteMember — Clerk org invitation; physicians carry their
// specialty on the invitation's public metadata (merged into the user on
// accept → webhook writes it to the members row). Clerk emails the invite;
// when RESEND_API_KEY is configured a branded notification goes out too.
const inviteSchema = z.object({
  email: z.email("Adresa de email nu este validă."),
  role: z.enum(["physician", "assistant", "admin"]),
  specialty: z.enum(SPECIALTY_VALUES).optional(),
});

const CLERK_ROLE: Record<string, string> = {
  physician: "org:physician",
  assistant: "org:assistant",
  admin: "org:admin",
};

export async function inviteTeamMember(params: z.infer<typeof inviteSchema>) {
  const parsed = inviteSchema.safeParse(params);
  if (!parsed.success) {
    return fail("VALIDATION", parsed.error.issues[0]?.message ?? "Date invalide.");
  }
  if (parsed.data.role === "physician" && !parsed.data.specialty) {
    return fail("VALIDATION", "Alegeți specialitatea medicului invitat.");
  }

  const { ctx, orgId } = await requireOwner();
  if (!ctx) return fail("FORBIDDEN", "Doar administratorul invită colegi.");

  const { userId } = await auth();
  try {
    const clerk = await clerkClient();
    await clerk.organizations.createOrganizationInvitation({
      organizationId: orgId,
      emailAddress: parsed.data.email,
      role: CLERK_ROLE[parsed.data.role],
      inviterUserId: userId ?? undefined,
      publicMetadata: parsed.data.specialty
        ? { specialty: parsed.data.specialty }
        : undefined,
    });
  } catch (err) {
    const clerkError = err as { errors?: { message?: string }[] };
    return fail(
      "CONFLICT",
      clerkError.errors?.[0]?.message ??
        "Invitația nu a putut fi trimisă — verificați adresa.",
    );
  }

  // Optional branded notification (env-gated; Clerk's own invite email is
  // the functional path).
  if (process.env.RESEND_API_KEY) {
    try {
      await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: process.env.RESEND_FROM ?? "NeuralMed <onboarding@resend.dev>",
          to: [parsed.data.email],
          subject: "Ați fost invitat(ă) într-un cabinet pe NeuralMed",
          text: "Ați primit o invitație de alăturare la un cabinet pe NeuralMed. Căutați emailul de invitație (trimis separat) pentru a o accepta.",
        }),
      });
    } catch {
      // Best-effort — the Clerk invitation already went out.
    }
  }

  return { ok: true as const, data: { email: parsed.data.email } };
}

// Advance the wizard exactly one step forward (resumable by construction —
// the page always renders the stored state).
const advanceSchema = z.object({ to: z.enum(ONBOARDING_STATES) });

export async function advanceOnboarding(params: z.infer<typeof advanceSchema>) {
  const parsed = advanceSchema.safeParse(params);
  if (!parsed.success) return fail("VALIDATION", "Pas necunoscut.");

  const { ctx } = await requireOwner();
  if (!ctx) return fail("FORBIDDEN", "Doar administratorul configurează cabinetul.");

  const practice = await db1.query.practices.findFirst({
    where: eq(practices.id, ctx.practiceId),
  });
  if (!practice) return fail("GONE", "Cabinetul nu există.");

  const from = practice.onboardingState as OnboardingState;
  if (!canAdvance(from, parsed.data.to)) {
    return fail("CONFLICT", "Pașii se parcurg în ordine.");
  }

  // Forms-step gate (TASK-026, FR-001): the practice can't go operational
  // without at least one PUBLISHED clinical-note template — the scribe has
  // no extraction contract otherwise.
  if (parsed.data.to === "operational") {
    const published = await db1.query.formTemplates.findFirst({
      where: (t, { and: all, eq: is, gt }) =>
        all(
          is(t.practiceId, ctx.practiceId),
          is(t.kind, "clinical_note"),
          gt(t.currentVersion, 0),
        ),
    });
    if (!published) {
      return fail(
        "CONFLICT",
        "Publicați mai întâi cel puțin o notă clinică (din document, șablon sau construită manual).",
      );
    }
  }

  await db1
    .update(practices)
    .set({ onboardingState: parsed.data.to })
    .where(eq(practices.id, ctx.practiceId));

  return { ok: true as const, data: { state: parsed.data.to } };
}
