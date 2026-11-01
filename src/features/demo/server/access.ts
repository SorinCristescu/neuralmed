import "server-only";

import { clerkClient } from "@clerk/nextjs/server";
import { and, count, desc, eq, gt, isNull, lte, or, sql } from "drizzle-orm";

import {
  accessState,
  CAP_WINDOW_DAYS,
  decideIssue,
  expiryAfterConfirm,
  signAccessToken,
  verifyAccessToken,
  type AccessState,
} from "@/features/demo/access";
import { demoAccessEmail, type DemoAccessEmail } from "@/features/demo/email";
import type { DemoType } from "@/features/platform/demoSchema";
import { sendViaResend, type EmailSender } from "@/features/notifications/server/email";
import { db1 } from "@/lib/db/tier1/client";
import { demoAccess, demoRequests } from "@/lib/db/tier1/schema";
import { demoAppUrl, type DemoAccessMetadata } from "@/lib/demo/access";
import { demoEntryUrl } from "@/lib/demo/entry";
import { receptionPhoneE164 } from "@/features/reception/phone";

// Prospect access to the demo app, in the REAL app (prod DB + Clerk):
// issue or re-send from Cereri demo, open on click (sign the prospect in on
// the demo deployment), extend on a confirmed meeting, revoke, and undo the
// Clerk side once an access has ended. Rules: features/demo/access.ts.
//
// The demo deployment reads the same `publicMetadata.demoAccess` it always
// has (src/lib/demo/cabinet.ts): kind "prospect" until expiresAt. The access
// id rides along so the Clerk user can be traced back to its row.

type ProspectMeta = DemoAccessMetadata & { accessId: string };

export const prospectMeta = (
  row: { id: string; expiresAt: Date },
  grantedAt: Date,
  phone: string | null = null,
): ProspectMeta => ({
  kind: "prospect",
  accessId: row.id,
  expiresAt: row.expiresAt.toISOString(),
  grantedAt: grantedAt.toISOString(),
  ...(phone ? { phone } : {}),
});

/** The E.164 phone from the demo request behind an access, or null. */
async function requestPhone(requestId: string | null): Promise<string | null> {
  if (!requestId) return null;
  const [request] = await db1
    .select({ phone: demoRequests.phone })
    .from(demoRequests)
    .where(eq(demoRequests.id, requestId))
    .limit(1);
  return request?.phone ? receptionPhoneE164(request.phone) : null;
}

/** Staff keep their own (permanent) demo access; never downgrade it. */
const isStaff = (publicMetadata: unknown) =>
  (publicMetadata as { demoAccess?: DemoAccessMetadata } | null)?.demoAccess?.kind === "staff";

function secret(): string | null {
  const s = process.env.DEMO_ACCESS_SECRET?.trim();
  return s && s.length >= 32 ? s : null;
}

function appBase(): string {
  return (process.env.APP_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
}

export function accessLink(id: string, key: string): string {
  return `${appBase()}/demo/acces/${signAccessToken(id, key)}`;
}

type AccessRow = typeof demoAccess.$inferSelect;

const DAY_MS = 86_400_000;

// ---------------------------------------------------------------- issue ---

export type IssueResult =
  | {
      ok: true;
      kind: "new" | "resend" | "throttled";
      link: string;
      expiresAt: string;
      /** The e-mail went out through Resend. False: copy the link or use `email`. */
      emailed: boolean;
      email: DemoAccessEmail;
    }
  | {
      ok: false;
      message: string;
      /** The e-mail hit the 2-in-90-days cap: staff may issue anyway. */
      cap?: true;
    };

export async function issueDemoAccess(
  requestId: string,
  now = new Date(),
  sender: EmailSender = sendViaResend,
  opts: { override?: boolean } = {},
): Promise<IssueResult> {
  const key = secret();
  if (!key) return { ok: false, message: "DEMO_ACCESS_SECRET nu este configurat." };

  const [request] = await db1.select().from(demoRequests).where(eq(demoRequests.id, requestId)).limit(1);
  if (!request) return { ok: false, message: "Cererea nu mai există." };
  const email = request.email.trim().toLowerCase();

  const decided = await db1.transaction(async (tx) => {
    // One open access per e-mail: serialize issuing for the same address.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`demo-access:${email}`}))`);
    const [open] = await tx
      .select()
      .from(demoAccess)
      .where(and(eq(demoAccess.email, email), isNull(demoAccess.revokedAt), gt(demoAccess.expiresAt, now)))
      .orderBy(desc(demoAccess.createdAt))
      .limit(1);
    const [{ n }] = await tx
      .select({ n: count() })
      .from(demoAccess)
      .where(
        and(eq(demoAccess.email, email), gt(demoAccess.createdAt, new Date(now.getTime() - CAP_WINDOW_DAYS * DAY_MS))),
      );
    const decision = decideIssue({ open: open ?? null, issuedInWindow: Number(n), now, override: opts.override });
    if (decision.kind !== "new") return { decision, row: open ?? null };
    const [row] = await tx
      .insert(demoAccess)
      .values({
        email,
        requestId: request.id,
        practiceName: request.practiceName,
        contactName: request.contactName,
        expiresAt: decision.expiresAt,
        createdAt: now,
      })
      .returning();
    return { decision, row };
  });

  if (decided.decision.kind === "cap" || !decided.row) {
    return {
      ok: false,
      message: `Adresa a primit deja 2 accesuri în ultimele ${CAP_WINDOW_DAYS} de zile. Decideți manual dacă îi mai dați unul (Baze de date → Cereri demo → «Trimite oricum»).`,
      cap: true,
    };
  }

  const row = decided.row;
  const link = accessLink(row.id, key);
  const message = demoAccessEmail({
    contactName: row.contactName,
    practiceName: row.practiceName,
    demoType: request.demoType as DemoType,
    link,
    expiresAt: row.expiresAt,
    message: request.message,
    assetBase: appBase(),
  });

  let emailed = false;
  if (decided.decision.kind !== "throttled") {
    emailed = await sender({ to: email, subject: message.subject, text: message.text, html: message.html }).catch(() => false);
    if (emailed) {
      await db1
        .update(demoAccess)
        .set({ sentCount: sql`${demoAccess.sentCount} + 1`, lastSentAt: now })
        .where(eq(demoAccess.id, row.id));
    }
  }

  return {
    ok: true,
    kind: decided.decision.kind,
    link,
    expiresAt: row.expiresAt.toISOString(),
    emailed,
    email: { ...message, to: email },
  };
}

// ----------------------------------------------------------------- open ---

export type OpenResult =
  | { ok: true; redirectTo: string }
  | { ok: false; reason: "invalid" | "expired" | "revoked" | "unavailable" };

// The prospect clicked the link: check it, make sure a Clerk user carries
// the access, and mint a 10-minute sign-in ticket for the demo deployment.
// The ticket goes in the URL fragment, so it never reaches a server log.
export async function openDemoAccess(token: string, now = new Date()): Promise<OpenResult> {
  const key = secret();
  const id = key ? verifyAccessToken(token, key) : null;
  if (!id) return { ok: false, reason: "invalid" };

  const [row] = await db1.select().from(demoAccess).where(eq(demoAccess.id, id)).limit(1);
  if (!row) return { ok: false, reason: "invalid" };
  const state = accessState(row, now);
  if (state !== "active") return { ok: false, reason: state };

  const demo = demoAppUrl();
  if (!demo) return { ok: false, reason: "unavailable" };

  const clerk = await clerkClient();
  const meta = prospectMeta(row, row.firstUsedAt ?? now, await requestPhone(row.requestId));

  let userId = row.clerkUserId;
  let owned = row.clerkUserOwned;
  if (!userId) {
    const existing = (await clerk.users.getUserList({ emailAddress: [row.email] })).data[0];
    if (existing) {
      // A real account with this e-mail: borrow it, never delete it.
      userId = existing.id;
      owned = false;
    } else {
      const [firstName, ...rest] = row.contactName.trim().split(/\s+/);
      const created = await clerk.users.createUser({
        emailAddress: [row.email],
        firstName,
        lastName: rest.join(" ") || undefined,
        skipPasswordRequirement: true,
        publicMetadata: { demoAccess: meta },
      });
      userId = created.id;
      owned = true;
    }
  }
  const user = await clerk.users.getUser(userId);
  if (!isStaff(user.publicMetadata)) {
    await clerk.users.updateUserMetadata(userId, { publicMetadata: { demoAccess: meta } });
  }

  await db1
    .update(demoAccess)
    .set({
      clerkUserId: userId,
      clerkUserOwned: owned,
      firstUsedAt: row.firstUsedAt ?? now,
      lastUsedAt: now,
    })
    .where(eq(demoAccess.id, row.id));

  const ticket = await clerk.signInTokens.createSignInToken({ userId, expiresInSeconds: 600 });
  // The first open of the link starts on Documentație (src/lib/demo/entry.ts).
  return { ok: true, redirectTo: demoEntryUrl(demo, ticket.token, { prospect: true, firstOpen: !row.firstUsedAt }) };
}

// --------------------------------------------------------- extend/revoke ---

// The team confirmed a meeting on this request: the e-mail's open access
// lasts until the meeting day + 14 days, when that is later.
export async function extendDemoAccessOnConfirm(requestId: string, now = new Date()): Promise<void> {
  const [request] = await db1.select().from(demoRequests).where(eq(demoRequests.id, requestId)).limit(1);
  if (!request || request.demoType === "link") return;
  const [open] = await db1
    .select()
    .from(demoAccess)
    .where(and(eq(demoAccess.email, request.email), isNull(demoAccess.revokedAt), gt(demoAccess.expiresAt, now)))
    .orderBy(desc(demoAccess.createdAt))
    .limit(1);
  if (!open) return;
  const expiresAt = expiryAfterConfirm(open.expiresAt, request.preferredDates ?? [], now);
  if (expiresAt.getTime() === open.expiresAt.getTime()) return;
  await db1.update(demoAccess).set({ expiresAt }).where(eq(demoAccess.id, open.id));
  if (open.clerkUserId) {
    const clerk = await clerkClient();
    const user = await clerk.users.getUser(open.clerkUserId).catch(() => null);
    if (user && !isStaff(user.publicMetadata)) {
      await clerk.users
        .updateUserMetadata(open.clerkUserId, {
          publicMetadata: {
            demoAccess: prospectMeta({ id: open.id, expiresAt }, open.firstUsedAt ?? now, await requestPhone(open.requestId)),
          },
        })
        .catch(() => undefined);
    }
  }
}

/** Ends the e-mail's open access now and undoes the Clerk side. */
export async function revokeDemoAccess(accessId: string, now = new Date()): Promise<boolean> {
  const [row] = await db1
    .update(demoAccess)
    .set({ revokedAt: now })
    .where(and(eq(demoAccess.id, accessId), isNull(demoAccess.revokedAt)))
    .returning();
  if (!row) return false;
  await cleanUp(row, now);
  return true;
}

/** Revokes the e-mail's open access, if it has one. */
export async function revokeOpenAccessForEmail(email: string, now = new Date()): Promise<boolean> {
  const [open] = await db1
    .select({ id: demoAccess.id })
    .from(demoAccess)
    .where(
      and(eq(demoAccess.email, email.trim().toLowerCase()), isNull(demoAccess.revokedAt), gt(demoAccess.expiresAt, now)),
    )
    .limit(1);
  return open ? revokeDemoAccess(open.id, now) : false;
}

// ----------------------------------------------------------------- sweep ---

// Daily (Inngest demo-access-expiry): every access that has ended and still
// has a Clerk side. The user we created is deleted, which also ends its
// sessions; a borrowed real account only loses the demo metadata.
export async function sweepDemoAccess(now = new Date()): Promise<{ cleaned: number }> {
  const ended = await db1
    .select()
    .from(demoAccess)
    .where(
      and(isNull(demoAccess.cleanedAt), or(lte(demoAccess.expiresAt, now), sql`${demoAccess.revokedAt} is not null`)),
    )
    .limit(200);
  let cleaned = 0;
  for (const row of ended) {
    if (await cleanUp(row, now)) cleaned += 1;
  }
  return { cleaned };
}

async function cleanUp(row: AccessRow, now: Date): Promise<boolean> {
  if (row.clerkUserId) {
    const clerk = await clerkClient();
    try {
      if (row.clerkUserOwned) await clerk.users.deleteUser(row.clerkUserId);
      else {
        const user = await clerk.users.getUser(row.clerkUserId);
        if (!isStaff(user.publicMetadata)) {
          await clerk.users.updateUserMetadata(row.clerkUserId, { publicMetadata: { demoAccess: null } });
        }
      }
    } catch (err) {
      // Already deleted in Clerk: nothing left to undo.
      const status = (err as { status?: number }).status;
      if (status !== 404) {
        console.error("[demo-access] cleanup failed:", err instanceof Error ? err.message : err);
        return false;
      }
    }
  }
  await db1.update(demoAccess).set({ cleanedAt: now }).where(eq(demoAccess.id, row.id));
  return true;
}

// ------------------------------------------------------------------ list ---

export type DemoAccessSummary = {
  id: string;
  state: AccessState;
  expiresAt: string;
  createdAt: string;
  firstUsedAt: string | null;
  sentCount: number;
};

/** The latest access per e-mail, for Cereri demo. */
export async function latestDemoAccessByEmail(now = new Date()): Promise<Map<string, DemoAccessSummary>> {
  const rows = await db1.select().from(demoAccess).orderBy(desc(demoAccess.createdAt)).limit(1000);
  const out = new Map<string, DemoAccessSummary>();
  for (const r of rows) {
    if (out.has(r.email)) continue;
    out.set(r.email, {
      id: r.id,
      state: accessState(r, now),
      expiresAt: r.expiresAt.toISOString(),
      createdAt: r.createdAt.toISOString(),
      firstUsedAt: r.firstUsedAt?.toISOString() ?? null,
      sentCount: r.sentCount,
    });
  }
  return out;
}
