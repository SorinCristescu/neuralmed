"use server";

import { isDemo } from "@/lib/demo/mode";
import { auth, clerkClient } from "@clerk/nextjs/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import {
  removeTeamMemberForContext,
  setMemberAdminForContext,
  setMemberClinicalRoleForContext,
  updateMemberForContext,
  type MemberChangeEffects,
} from "@/features/onboarding/server/members";
import { SPECIALTY_VALUES } from "@/features/onboarding/specialties";
import { isValidRoPhone } from "@/features/platform/demoSchema";
import { receptionPhoneE164 } from "@/features/reception/phone";
import {
  canAdvance,
  ONBOARDING_STATES,
  type OnboardingState,
} from "@/features/onboarding/steps";
import { canManage } from "@/lib/auth/capabilities";
import { trackServer } from "@/lib/analytics-server";
import { getPracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { cabinetTelephony, members, practices } from "@/lib/db/tier1/schema";

// Onboarding wizard server actions (TASK-025, FR-001, PRD § API —
// onboarding.*). Per the API philosophy: Zod-validate → resolve member →
// authorize → execute; { ok, data } | { ok:false, error:{ code, message } }.
// Wizard mutations are business administration: they demand admin
// capability (canManage) — the DB is_admin flag is the source of truth.

export type OnboardingErrorCode = "FORBIDDEN" | "VALIDATION" | "CONFLICT" | "GONE";
export type OnboardingFailure = {
  ok: false;
  error: { code: OnboardingErrorCode; message: string };
};

function fail(code: OnboardingErrorCode, message: string): OnboardingFailure {
  return { ok: false, error: { code, message } };
}

// Demo deployment (docs/plans/cabinet-demo.md): the demo shares the real
// Clerk instance, so anything that would change the REAL organization or
// send a real invitation is refused there. DB-only changes inside the demo
// cabinet stay allowed.
const DEMO_CLERK_REFUSED = fail(
  "FORBIDDEN",
  "În cabinetul demo nu se pot trimite invitații și nu se modifică echipa reală. Folosiți rolurile demo din pagina Configurator demo.",
);

async function requireAdmin() {
  const [{ orgId }, ctx] = await Promise.all([auth(), getPracticeContext()]);
  if (!orgId || !canManage(ctx)) {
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
      practice: {
        name: practice.name,
        specialty: practice.specialty,
        phone: practice.contactPhone ?? "",
        email: practice.contactEmail ?? "",
        city: practice.city ?? "",
        address: practice.addressLine ?? "",
      },
      team: team.map((m) => ({
        id: m.id,
        clerkUserId: m.clerkUserId,
        displayName: m.displayName,
        clinicalRole: m.role,
        isAdmin: m.isAdmin,
        specialty: m.specialty,
        status: m.status as "active" | "suspended",
        adminUntil: m.adminUntil?.toISOString() ?? null,
      })),
      physicianCount: team.filter((m) => m.role === "physician").length,
      self: { memberId: ctx.memberId, isAdmin: ctx.isAdmin, clinicalRole: ctx.clinicalRole },
    },
  };
}

// Step 1 (Date cabinet): practice name + primary specialty. Contact/postal
// data lives in its own step (saveContactStep). Saves are advance-free — the
// wizard drives Back/Next and bumps the frontier via advanceOnboarding — so a
// step can be revisited and re-saved without a state conflict.
const accountSchema = z.object({
  name: z.string().trim().min(2, "Numele cabinetului este obligatoriu.").max(255),
  specialty: z.enum(SPECIALTY_VALUES),
});

export async function saveAccountStep(params: z.infer<typeof accountSchema>) {
  const parsed = accountSchema.safeParse(params);
  if (!parsed.success) {
    return fail("VALIDATION", parsed.error.issues[0]?.message ?? "Date invalide.");
  }
  const { ctx, orgId } = await requireAdmin();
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
  // Never in the demo: its cabinet is a copy, the Clerk org is the real one.
  if (!isDemo()) try {
    const clerk = await clerkClient();
    await clerk.organizations.updateOrganization(orgId, {
      name: parsed.data.name,
    });
  } catch {
    // Cosmetic sync — tier1 already holds the truth for the app.
  }

  return { ok: true as const, data: {} };
}

// Step 2 (Adresă și contact): the practice's own business contact data
// (non-PHI) → the 0026 contact columns. Advance-free, like saveAccountStep.
const contactSchema = z.object({
  phone: z
    .string()
    .trim()
    .refine(isValidRoPhone, "Număr de telefon invalid (ex.: 0722 123 456)."),
  email: z.email("Adresă de email invalidă.").max(255),
  city: z.string().trim().min(2, "Orașul este obligatoriu.").max(120),
  address: z.string().trim().min(3, "Adresa este obligatorie.").max(255),
});

export async function saveContactStep(params: z.infer<typeof contactSchema>) {
  const parsed = contactSchema.safeParse(params);
  if (!parsed.success) {
    return fail("VALIDATION", parsed.error.issues[0]?.message ?? "Date invalide.");
  }
  const { ctx } = await requireAdmin();
  if (!ctx) return fail("FORBIDDEN", "Doar administratorul configurează cabinetul.");

  // The number declared here is the cabinet's OWN line — it stays at their
  // carrier and we never port it (brief Invariant #1). It seeds the
  // telephony row so the forwarding codes can be generated later; the
  // NeuralMed number is provisioned separately by platform staff.
  const realPhone = receptionPhoneE164(parsed.data.phone);
  if (!realPhone) {
    return fail("VALIDATION", "Număr de telefon invalid (ex.: 0722 123 456).");
  }

  await db1
    .update(practices)
    .set({
      contactPhone: parsed.data.phone,
      contactEmail: parsed.data.email,
      city: parsed.data.city,
      addressLine: parsed.data.address,
    })
    .where(eq(practices.id, ctx.practiceId));

  await db1
    .insert(cabinetTelephony)
    .values({ practiceId: ctx.practiceId, realPhone })
    .onConflictDoUpdate({
      target: cabinetTelephony.practiceId,
      set: { realPhone, updatedAt: new Date() },
    });

  return { ok: true as const, data: {} };
}

// onboarding.inviteMember — Clerk org invitation; physicians carry their
// specialty on the invitation's public metadata (merged into the user on
// accept → webhook writes it to the members row). Clerk emails the invite;
// when RESEND_API_KEY is configured a branded notification goes out too.
const inviteSchema = z.object({
  email: z.email("Adresa de email nu este validă."),
  role: z.enum(["physician", "assistant", "receptionist", "admin"]),
  specialty: z.enum(SPECIALTY_VALUES).optional(),
});

export async function inviteTeamMember(params: z.infer<typeof inviteSchema>) {
  const parsed = inviteSchema.safeParse(params);
  if (!parsed.success) {
    return fail("VALIDATION", parsed.error.issues[0]?.message ?? "Date invalide.");
  }
  if (parsed.data.role === "physician" && !parsed.data.specialty) {
    return fail("VALIDATION", "Alegeți specialitatea medicului invitat.");
  }
  if (isDemo()) return DEMO_CLERK_REFUSED;

  const { ctx, orgId } = await requireAdmin();
  if (!ctx) return fail("FORBIDDEN", "Doar administratorul invită colegi.");

  // Clinical roles are no longer represented in Clerk (only the built-in
  // org:admin/org:member) — the clinical function travels in publicMetadata
  // and is applied by the sync layer when the invite is accepted.
  const isAdminInvite = parsed.data.role === "admin";
  const clinicalRole = isAdminInvite ? "none" : parsed.data.role;

  try {
    const clerk = await clerkClient();
    // No `inviterUserId`: authorization is the DB isAdmin gate above
    // (requireAdmin) — the source of truth. Passing the inviter would make
    // Clerk ALSO enforce its own org-role permission on that user, which can
    // diverge from the DB (the Clerk role sync in setMemberAdmin is
    // best-effort) and wrongly block a legitimately-authorized admin. The
    // invitation is created under the backend key's authority instead.
    await clerk.organizations.createOrganizationInvitation({
      organizationId: orgId,
      emailAddress: parsed.data.email,
      role: isAdminInvite ? "org:admin" : "org:member",
      publicMetadata: { clinicalRole, specialty: parsed.data.specialty },
    });
  } catch (err) {
    const clerkError = err as { errors?: { message?: string }[] };
    return fail(
      "CONFLICT",
      clerkError.errors?.[0]?.message ??
        "Invitația nu a putut fi trimisă — verificați adresa.",
    );
  }

  // The invitation e-mail itself is ours: Clerk hands it to the email.created
  // webhook, which sends it in Romanian (src/lib/email/clerk.ts).
  return { ok: true as const, data: { email: parsed.data.email } };
}

// onboarding.declareSelfPhysician — an admin who onboarded as a pure admin
// (clinicalRole "none") declares themself a treating physician too.
const declareSelfSchema = z.object({ specialty: z.enum(SPECIALTY_VALUES) });

export async function declareSelfPhysician(params: z.infer<typeof declareSelfSchema>) {
  const parsed = declareSelfSchema.safeParse(params);
  if (!parsed.success) {
    return fail("VALIDATION", parsed.error.issues[0]?.message ?? "Date invalide.");
  }
  const { ctx } = await requireAdmin();
  if (!ctx) return fail("FORBIDDEN", "Doar administratorul își poate declara rolul clinic.");
  if (ctx.clinicalRole !== "none") {
    return fail("CONFLICT", "Aveți deja un rol clinic.");
  }
  return setMemberClinicalRoleForContext(ctx, {
    memberId: ctx.memberId,
    clinicalRole: "physician",
    specialty: parsed.data.specialty,
  });
}

// onboarding.setMemberClinicalRole — admin-only; changes a colleague's
// clinical function. Physicians require a specialty.
const setClinicalRoleSchema = z.object({
  memberId: z.uuid(),
  clinicalRole: z.enum(["physician", "assistant", "receptionist", "none"]),
  specialty: z.enum(SPECIALTY_VALUES).optional(),
});

export async function setMemberClinicalRole(params: z.infer<typeof setClinicalRoleSchema>) {
  const parsed = setClinicalRoleSchema.safeParse(params);
  if (!parsed.success) {
    return fail("VALIDATION", parsed.error.issues[0]?.message ?? "Date invalide.");
  }
  const { ctx } = await requireAdmin();
  if (!ctx) return fail("FORBIDDEN", "Doar administratorul modifică rolurile clinice.");
  return setMemberClinicalRoleForContext(ctx, parsed.data);
}

// onboarding.setMemberAdmin — admin-only; toggles the business/admin
// dimension, with a last-admin guard and a best-effort Clerk membership bump
// (the DB is the source of truth for authorization).
const setAdminSchema = z.object({ memberId: z.uuid(), isAdmin: z.boolean() });

export async function setMemberAdmin(params: z.infer<typeof setAdminSchema>) {
  const parsed = setAdminSchema.safeParse(params);
  if (!parsed.success) return fail("VALIDATION", "Parametri invalizi.");
  const { ctx, orgId } = await requireAdmin();
  if (!ctx) return fail("FORBIDDEN", "Doar administratorul modifică rolurile de administrare.");

  const result = await setMemberAdminForContext(ctx, parsed.data);
  if (!result.ok) return fail(result.error.code as OnboardingErrorCode, result.error.message);

  const member = await db1.query.members.findFirst({
    where: eq(members.id, parsed.data.memberId),
  });
  if (member?.clerkUserId && !isDemo()) {
    try {
      const clerk = await clerkClient();
      await clerk.organizations.updateOrganizationMembership({
        organizationId: orgId,
        userId: member.clerkUserId,
        role: parsed.data.isAdmin ? "org:admin" : "org:member",
      });
    } catch {
      // Best-effort — tier1.members.is_admin is already the source of truth.
    }
  }

  return { ok: true as const };
}

// onboarding.updateTeamMember — Organizație › Membri › „Modifică” (#178):
// clinical role, admin grant (permanent or until a date) and access
// (Activ/Suspendat), saved together. Only the fields the dialog changed are
// sent. The DB is the source of truth; Clerk then mirrors the admin role and,
// on suspension, loses the member's sessions (both best-effort, never in the
// demo, which shares the real Clerk instance).
const updateMemberSchema = z.object({
  memberId: z.uuid(),
  clinicalRole: z
    .object({
      role: z.enum(["physician", "assistant", "receptionist", "none"]),
      specialty: z.enum(SPECIALTY_VALUES).optional(),
    })
    .optional(),
  admin: z.object({ isAdmin: z.boolean(), until: z.iso.datetime({ offset: true }).nullable() }).optional(),
  status: z.enum(["active", "suspended"]).optional(),
});

export async function updateTeamMember(params: z.infer<typeof updateMemberSchema>) {
  const parsed = updateMemberSchema.safeParse(params);
  if (!parsed.success) return fail("VALIDATION", parsed.error.issues[0]?.message ?? "Date invalide.");
  const ctx = await getPracticeContext();
  if (!canManage(ctx)) return fail("FORBIDDEN", "Doar administratorul modifică membrii.");

  const { memberId, clinicalRole, admin, status } = parsed.data;
  const demo = isDemo();
  const { orgId } = demo ? { orgId: null } : await auth();
  // The titular (#171): the Clerk org:owner; the „owner” persona in the demo.
  let ownerClerkUserId: string | null = null;
  if (!demo && orgId) {
    const clerk = await clerkClient();
    const list = await clerk.organizations.getOrganizationMembershipList({ organizationId: orgId, limit: 100 });
    ownerClerkUserId = list.data.find((m) => m.role === "org:owner")?.publicUserData?.userId ?? null;
  }

  const result = await updateMemberForContext(
    ctx,
    {
      memberId,
      change: {
        ...(clinicalRole ? { clinicalRole } : {}),
        ...(admin ? { admin: { isAdmin: admin.isAdmin, until: admin.until ? new Date(admin.until) : null } } : {}),
        ...(status ? { status } : {}),
      },
    },
    {
      isOwner: (m) => (demo ? m.demoPersona === "owner" : !!ownerClerkUserId && m.clerkUserId === ownerClerkUserId),
    },
  );
  if (!result.ok) return fail(result.error.code as OnboardingErrorCode, result.error.message);
  if (!demo && orgId) await mirrorInClerk(orgId, result.effects);
  return { ok: true as const };
}

async function mirrorInClerk(orgId: string, effects: MemberChangeEffects) {
  const clerk = await clerkClient();
  if (effects.clerkRole) {
    try {
      await clerk.organizations.updateOrganizationMembership({
        organizationId: orgId,
        userId: effects.clerkUserId,
        role: effects.clerkRole,
      });
    } catch (err) {
      console.error("[members] Clerk role mirror failed:", err instanceof Error ? err.message : err);
    }
  }
  if (effects.revokeSessions) {
    // Signs the person out of every cabinet; the others let them back in,
    // this one refuses them until reactivation (getPracticeContext).
    try {
      const sessions = await clerk.sessions.getSessionList({ userId: effects.clerkUserId, status: "active" });
      await Promise.all(sessions.data.map((sess) => clerk.sessions.revokeSession(sess.id)));
    } catch (err) {
      console.error("[members] Clerk session revocation failed:", err instanceof Error ? err.message : err);
    }
  }
}

// onboarding.removeTeamMember — admin-only; deletes the Clerk membership
// (the webhook syncs the tier1 row away). Refused with the open-drafts
// count while the member owns unfinished clinical work (TASK-077, PRD §
// Edge Cases — Billing & platform).
const removeMemberSchema = z.object({ memberId: z.uuid() });

export async function removeTeamMember(params: z.infer<typeof removeMemberSchema>) {
  const parsed = removeMemberSchema.safeParse(params);
  if (!parsed.success) return fail("VALIDATION", "Parametri invalizi.");
  const { ctx, orgId } = await requireAdmin();
  if (!ctx) return fail("FORBIDDEN", "Doar administratorul poate elimina membri.");
  if (isDemo()) return DEMO_CLERK_REFUSED;

  const clerk = await clerkClient();

  // Owner guard (defense-in-depth; the UI also hides the control): the
  // organization owner — the creator, Clerk role org:owner — can never be
  // removed. Match the target's Clerk id against the org owner's.
  const target = await db1.query.members.findFirst({
    where: and(
      eq(members.id, parsed.data.memberId),
      eq(members.practiceId, ctx.practiceId),
    ),
  });
  if (target) {
    const memberships =
      await clerk.organizations.getOrganizationMembershipList({
        organizationId: orgId,
        limit: 100,
      });
    const owner = memberships.data.find((m) => m.role === "org:owner");
    if (owner?.publicUserData?.userId === target.clerkUserId) {
      return fail("FORBIDDEN", "Proprietarul organizației nu poate fi eliminat.");
    }
  }

  const result = await removeTeamMemberForContext(ctx, parsed.data, async (clerkUserId) => {
    await clerk.organizations.deleteOrganizationMembership({
      organizationId: orgId,
      userId: clerkUserId,
    });
  });
  if (!result.ok) return fail(result.error.code as OnboardingErrorCode, result.error.message);
  return { ok: true as const };
}

// Advance the wizard exactly one step forward (resumable by construction —
// the page always renders the stored state).
const advanceSchema = z.object({ to: z.enum(ONBOARDING_STATES) });

export async function advanceOnboarding(params: z.infer<typeof advanceSchema>) {
  const parsed = advanceSchema.safeParse(params);
  if (!parsed.success) return fail("VALIDATION", "Pas necunoscut.");

  const { ctx } = await requireAdmin();
  if (!ctx) return fail("FORBIDDEN", "Doar administratorul configurează cabinetul.");

  const practice = await db1.query.practices.findFirst({
    where: eq(practices.id, ctx.practiceId),
  });
  if (!practice) return fail("GONE", "Cabinetul nu există.");

  const from = practice.onboardingState as OnboardingState;
  if (!canAdvance(from, parsed.data.to)) {
    return fail("CONFLICT", "Pașii se parcurg în ordine.");
  }

  await db1
    .update(practices)
    .set({ onboardingState: parsed.data.to })
    .where(eq(practices.id, ctx.practiceId));

  // Funnel event (TASK-081): the signup → active leg. The COMPLETED step is
  // the one just left; `to` names it implicitly via the transition.
  await trackServer("onboarding_step_completed", {
    practiceId: ctx.practiceId,
    from,
    to: parsed.data.to,
  });

  return { ok: true as const, data: { state: parsed.data.to } };
}
