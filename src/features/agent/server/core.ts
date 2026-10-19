import "server-only";

import { randomBytes } from "node:crypto";

import { and, asc, desc, eq, gt, inArray, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";

import { canManage, isPhysician } from "@/lib/auth/capabilities";
import type { PracticeContext } from "@/lib/auth/context";
import {
  displayPairingCode,
  generatePairingCode,
  isEd25519PublicKey,
  normalisePairingCode,
  parseCertificate,
  providerFromIssuer,
  sessionMessage,
  sha256Hex,
  verifyEd25519,
  verifyProof,
} from "@/lib/agent/crypto";
import { agentHubWsUrl, disconnectAgent, dispatchToAgent } from "@/lib/agent/hub";
import { AGENT_TOKEN_TTL_MS, signAgentToken, verifyAgentToken } from "@/lib/agent/token";
import { db1 } from "@/lib/db/tier1/client";
import {
  agentDevice,
  agentDeviceCertificate,
  agentJob,
  agentPairingCode,
  members,
  practices,
  signingCredential,
} from "@/lib/db/tier1/schema";

// The NeuralMed agent, App side (docs/cnas-agent-protocol.md).
//
// Every function takes its caller explicitly — a PracticeContext for people,
// a verified device for agents, nothing for the hub callback (HMAC-checked at
// the route) — so the isolation tests drive them without Clerk.
//
// Invariants:
//   - a practice only ever sees and acts on its own devices and certificates;
//   - a revoked device can do nothing (no token, no inventory, no job result);
//   - a certificate becomes a physician's signing_credential ONLY after a
//     proof signed by its key, on a job that physician started.

const PAIRING_TTL_MS = 10 * 60_000;
const SESSION_SKEW_MS = 60_000;
const PROVE_TTL_MS = 3 * 60_000;
const EXPIRING_DAYS = 45;
const MAX_CERTS = 50;

type Fail = { ok: false; error: string; code?: string };

// ── Pairing codes, devices ────────────────────────────────────────────────
//
// Who may do what with a computer:
//   admin      add, list all, disconnect any
//   physician  add (for their own office or laptop), list and disconnect
//              only the computers they added themselves
//   others     nothing
// A computer still belongs to the cabinet: any physician there can claim a
// certificate on it, and the admin can always disconnect it.

const canAddComputer = (ctx: PracticeContext) => canManage(ctx) || isPhysician(ctx);

export async function createPairingCodeForContext(
  ctx: PracticeContext,
): Promise<{ ok: true; code: string; expiresAt: string } | Fail> {
  if (!canAddComputer(ctx)) {
    return { ok: false, error: "Doar administratorul sau un medic adaugă calculatoare." };
  }
  const code = generatePairingCode();
  const expiresAt = new Date(Date.now() + PAIRING_TTL_MS);
  await db1.insert(agentPairingCode).values({
    practiceId: ctx.practiceId,
    codeHash: sha256Hex(code),
    createdBy: ctx.memberId,
    expiresAt,
  });
  return { ok: true, code: displayPairingCode(code), expiresAt: expiresAt.toISOString() };
}

export type DeviceSummary = {
  id: string;
  name: string;
  platform: string;
  agentVersion: string | null;
  status: string;
  online: boolean;
  lastSeenAt: string | null;
  createdAt: string;
  certificateCount: number;
};

/**
 * scope "all": every computer of the cabinet (admin only).
 * scope "mine": the computers this member added (admin or physician).
 */
export async function listDevicesForContext(
  ctx: PracticeContext,
  scope: "all" | "mine" = "all",
): Promise<DeviceSummary[] | null> {
  if (scope === "all" ? !canManage(ctx) : !canAddComputer(ctx)) return null;
  const rows = await db1
    .select({
      id: agentDevice.id,
      name: agentDevice.name,
      platform: agentDevice.platform,
      agentVersion: agentDevice.agentVersion,
      status: agentDevice.status,
      online: agentDevice.online,
      lastSeenAt: agentDevice.lastSeenAt,
      createdAt: agentDevice.createdAt,
      certificateCount: sql<number>`(
        select count(*)::int from tier1.agent_device_certificate c where c.device_id = ${agentDevice.id}
      )`,
    })
    .from(agentDevice)
    .where(
      scope === "all"
        ? eq(agentDevice.practiceId, ctx.practiceId)
        : and(eq(agentDevice.practiceId, ctx.practiceId), eq(agentDevice.pairedBy, ctx.memberId)),
    )
    .orderBy(desc(agentDevice.status), asc(agentDevice.name));
  return rows.map((r) => ({
    ...r,
    lastSeenAt: r.lastSeenAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function revokeDeviceForContext(
  ctx: PracticeContext,
  deviceId: string,
): Promise<{ ok: true } | Fail> {
  if (!canAddComputer(ctx)) {
    return { ok: false, error: "Doar administratorul sau un medic deconectează calculatoare." };
  }
  const updated = await db1
    .update(agentDevice)
    .set({ status: "revoked", revokedAt: new Date(), revokedBy: ctx.memberId, online: false })
    .where(
      and(
        eq(agentDevice.id, deviceId),
        eq(agentDevice.practiceId, ctx.practiceId),
        eq(agentDevice.status, "active"),
        // A physician who is not admin disconnects only their own computers.
        canManage(ctx) ? undefined : eq(agentDevice.pairedBy, ctx.memberId),
      ),
    )
    .returning({ id: agentDevice.id });
  if (updated.length === 0) return { ok: false, error: "Calculatorul nu există sau este deja deconectat." };
  // The device's certificates are no longer reachable through it.
  await db1.delete(agentDeviceCertificate).where(eq(agentDeviceCertificate.deviceId, deviceId));
  await disconnectAgent(deviceId);
  return { ok: true };
}

export async function requestInventoryForContext(
  ctx: PracticeContext,
  deviceId: string,
): Promise<{ ok: true; delivered: boolean } | Fail> {
  if (!canManage(ctx) && !isPhysician(ctx)) {
    return { ok: false, error: "Nu aveți acces la calculatoarele cabinetului." };
  }
  const device = await activeDevice(deviceId, ctx.practiceId);
  if (!device) return { ok: false, error: "Calculatorul nu există sau este deconectat." };
  const job = await createJob(ctx, deviceId, "inventory", {}, PROVE_TTL_MS);
  const delivered = await dispatchJob(job);
  return { ok: true, delivered };
}

// ── Agent: pair, session, inventory ───────────────────────────────────────

export const pairRequestSchema = z.object({
  code: z.string().max(20),
  publicKey: z.string().max(64).refine(isEd25519PublicKey, "publicKey"),
  name: z.string().trim().min(1).max(80),
  platform: z.enum(["windows", "darwin", "linux"]),
  agentVersion: z.string().max(32).optional(),
});

export async function redeemPairingCode(
  input: z.infer<typeof pairRequestSchema>,
): Promise<{ ok: true; deviceId: string; practiceName: string; hubUrl: string } | { ok: false; status: 410 }> {
  const code = normalisePairingCode(input.code);
  if (!code) return { ok: false, status: 410 };

  return db1.transaction(async (tx) => {
    const [row] = await tx
      .select({ id: agentPairingCode.id, practiceId: agentPairingCode.practiceId, createdBy: agentPairingCode.createdBy })
      .from(agentPairingCode)
      .where(
        and(
          eq(agentPairingCode.codeHash, sha256Hex(code)),
          isNull(agentPairingCode.usedAt),
          gt(agentPairingCode.expiresAt, new Date()),
        ),
      )
      .for("update")
      .limit(1);
    if (!row) return { ok: false as const, status: 410 as const };

    const [existingKey] = await tx
      .select({ id: agentDevice.id })
      .from(agentDevice)
      .where(eq(agentDevice.publicKey, input.publicKey))
      .limit(1);
    if (existingKey) return { ok: false as const, status: 410 as const };

    const [device] = await tx
      .insert(agentDevice)
      .values({
        practiceId: row.practiceId,
        name: input.name,
        platform: input.platform,
        publicKey: input.publicKey,
        agentVersion: input.agentVersion ?? null,
        pairedBy: row.createdBy,
        lastSeenAt: new Date(),
      })
      .returning({ id: agentDevice.id });
    await tx
      .update(agentPairingCode)
      .set({ usedAt: new Date(), deviceId: device.id })
      .where(eq(agentPairingCode.id, row.id));
    const [practice] = await tx
      .select({ name: practices.name })
      .from(practices)
      .where(eq(practices.id, row.practiceId))
      .limit(1);
    return {
      ok: true as const,
      deviceId: device.id,
      practiceName: practice?.name ?? "",
      hubUrl: agentHubWsUrl(),
    };
  });
}

export const sessionRequestSchema = z.object({
  deviceId: z.uuid(),
  ts: z.number().int(),
  nonce: z.string().min(8).max(64),
  signature: z.string().max(200),
});

export type SessionOutcome =
  | { ok: true; token: string; expiresAt: number; hubUrl: string }
  | { ok: false; error: "unauthorized" }
  | { ok: false; error: "clock_skew"; serverTime: number };

export async function issueSessionToken(
  input: z.infer<typeof sessionRequestSchema>,
  now: number = Date.now(),
): Promise<SessionOutcome> {
  const unauthorized = { ok: false as const, error: "unauthorized" as const };
  const secret = process.env.AGENT_JWT_SECRET;
  if (!secret) {
    console.error("[agent] AGENT_JWT_SECRET is not set — refusing every session.");
    return unauthorized;
  }
  const [device] = await db1
    .select({ id: agentDevice.id, practiceId: agentDevice.practiceId, publicKey: agentDevice.publicKey })
    .from(agentDevice)
    .where(and(eq(agentDevice.id, input.deviceId), eq(agentDevice.status, "active")))
    .limit(1);
  if (!device) return unauthorized;
  if (!verifyEd25519(device.publicKey, sessionMessage(input.deviceId, input.ts, input.nonce), input.signature)) {
    return unauthorized;
  }
  // Checked AFTER the signature, so only a genuine, active device learns that
  // its clock is off — a wrong clock must not look like revocation (§2).
  if (Math.abs(now - input.ts) > SESSION_SKEW_MS) {
    return { ok: false, error: "clock_skew", serverTime: now };
  }
  await db1.update(agentDevice).set({ lastSeenAt: new Date(now) }).where(eq(agentDevice.id, device.id));
  const expiresAt = now + AGENT_TOKEN_TTL_MS;
  return {
    ok: true,
    token: signAgentToken({ sub: device.id, pid: device.practiceId, exp: expiresAt }, secret),
    expiresAt,
    hubUrl: agentHubWsUrl(),
  };
}

export type AuthenticatedDevice = { deviceId: string; practiceId: string };

/** Bearer token → active device, or null. Re-checks revocation every call. */
export async function authenticateAgent(
  authorization: string | null,
): Promise<AuthenticatedDevice | null> {
  const token = authorization?.replace(/^Bearer\s+/i, "") ?? "";
  const claims = verifyAgentToken(token, process.env.AGENT_JWT_SECRET ?? "");
  if (!claims) return null;
  const device = await activeDevice(claims.sub, claims.pid);
  return device ? { deviceId: device.id, practiceId: device.practiceId } : null;
}

export const inventoryRequestSchema = z.object({
  certificates: z
    .array(
      z.object({
        der: z.string().min(100).max(20_000),
        source: z.enum(["pkcs11", "cng", "keychain", "file"]),
        tokenLabel: z.string().max(120).optional(),
      }),
    )
    .max(MAX_CERTS),
});

export async function replaceInventory(
  device: AuthenticatedDevice,
  input: z.infer<typeof inventoryRequestSchema>,
): Promise<{ accepted: number }> {
  const seen = new Set<string>();
  const rows: (typeof agentDeviceCertificate.$inferInsert)[] = [];
  for (const c of input.certificates) {
    let parsed;
    try {
      parsed = parseCertificate(c.der);
    } catch {
      continue; // garbage from one slot must not hide the rest
    }
    if (seen.has(parsed.thumbprint)) continue;
    seen.add(parsed.thumbprint);
    rows.push({
      deviceId: device.deviceId,
      practiceId: device.practiceId,
      thumbprintSha256: parsed.thumbprint,
      certificateDer: parsed.derB64,
      subject: parsed.subject,
      subjectCn: parsed.subjectCn,
      issuer: parsed.issuer,
      issuerCn: parsed.issuerCn,
      serial: parsed.serial,
      validFrom: parsed.validFrom,
      validTo: parsed.validTo,
      source: c.source,
      tokenLabel: c.tokenLabel ?? null,
    });
  }
  await db1.transaction(async (tx) => {
    await tx.delete(agentDeviceCertificate).where(eq(agentDeviceCertificate.deviceId, device.deviceId));
    if (rows.length) await tx.insert(agentDeviceCertificate).values(rows);
    await tx.update(agentDevice).set({ lastSeenAt: new Date() }).where(eq(agentDevice.id, device.deviceId));
  });
  return { accepted: rows.length };
}

// ── Physician: claim a certificate (prove) ────────────────────────────────

export type CertificateOption = {
  deviceId: string;
  deviceName: string;
  deviceOnline: boolean;
  thumbprint: string;
  subjectCn: string | null;
  issuerCn: string | null;
  provider: string;
  validTo: string;
  expired: boolean;
  /** mine = already my proven credential; other = a colleague's */
  claimedBy: "mine" | "other" | null;
};

export type MyCredential = {
  id: string;
  subject: string | null;
  provider: string;
  validTo: string | null;
  status: string;
  provenAt: string | null;
  deviceName: string | null;
};

export async function getMyCertificatesForContext(
  ctx: PracticeContext,
): Promise<{ options: CertificateOption[]; credentials: MyCredential[] } | null> {
  if (!isPhysician(ctx)) return null;
  const [inventory, claims, mine] = await Promise.all([
    db1
      .select({
        deviceId: agentDevice.id,
        deviceName: agentDevice.name,
        deviceOnline: agentDevice.online,
        thumbprint: agentDeviceCertificate.thumbprintSha256,
        subjectCn: agentDeviceCertificate.subjectCn,
        issuer: agentDeviceCertificate.issuer,
        issuerCn: agentDeviceCertificate.issuerCn,
        validTo: agentDeviceCertificate.validTo,
      })
      .from(agentDeviceCertificate)
      .innerJoin(agentDevice, eq(agentDevice.id, agentDeviceCertificate.deviceId))
      .where(and(eq(agentDeviceCertificate.practiceId, ctx.practiceId), eq(agentDevice.status, "active")))
      .orderBy(asc(agentDeviceCertificate.subjectCn)),
    db1
      .select({ thumbprint: signingCredential.thumbprintSha256, memberId: signingCredential.memberId })
      .from(signingCredential)
      .where(and(eq(signingCredential.practiceId, ctx.practiceId), ne(signingCredential.status, "revoked"))),
    db1
      .select({
        id: signingCredential.id,
        subject: signingCredential.certificateSubject,
        provider: signingCredential.provider,
        validTo: signingCredential.validTo,
        status: signingCredential.status,
        provenAt: signingCredential.provenAt,
        deviceName: agentDevice.name,
      })
      .from(signingCredential)
      .leftJoin(agentDevice, eq(agentDevice.id, signingCredential.deviceId))
      .where(and(eq(signingCredential.practiceId, ctx.practiceId), eq(signingCredential.memberId, ctx.memberId)))
      .orderBy(desc(signingCredential.validTo)),
  ]);
  const claimOf = new Map(claims.map((c) => [c.thumbprint, c.memberId]));
  const now = Date.now();
  return {
    options: inventory.map((r) => {
      const owner = claimOf.get(r.thumbprint);
      return {
        deviceId: r.deviceId,
        deviceName: r.deviceName,
        deviceOnline: r.deviceOnline,
        thumbprint: r.thumbprint,
        subjectCn: r.subjectCn,
        issuerCn: r.issuerCn,
        provider: providerFromIssuer(r.issuer),
        validTo: r.validTo.toISOString(),
        expired: r.validTo.getTime() < now,
        claimedBy: owner === undefined ? null : owner === ctx.memberId ? "mine" : "other",
      };
    }),
    credentials: mine.map((m) => ({
      ...m,
      provenAt: m.provenAt?.toISOString() ?? null,
    })),
  };
}

export async function startProofForContext(
  ctx: PracticeContext,
  input: { deviceId: string; thumbprint: string },
): Promise<{ ok: true; jobId: string; delivered: boolean } | Fail> {
  if (!isPhysician(ctx)) return { ok: false, error: "Doar medicii își conectează certificatul." };
  const device = await activeDevice(input.deviceId, ctx.practiceId);
  if (!device) return { ok: false, error: "Calculatorul nu există sau este deconectat." };

  const [cert] = await db1
    .select({ validTo: agentDeviceCertificate.validTo })
    .from(agentDeviceCertificate)
    .where(
      and(
        eq(agentDeviceCertificate.deviceId, input.deviceId),
        eq(agentDeviceCertificate.thumbprintSha256, input.thumbprint),
      ),
    )
    .limit(1);
  if (!cert) return { ok: false, error: "Certificatul nu mai apare pe acest calculator." };
  if (cert.validTo.getTime() < Date.now()) return { ok: false, error: "Certificatul a expirat." };

  const [claim] = await db1
    .select({ memberId: signingCredential.memberId })
    .from(signingCredential)
    .where(
      and(
        eq(signingCredential.practiceId, ctx.practiceId),
        eq(signingCredential.thumbprintSha256, input.thumbprint),
        ne(signingCredential.status, "revoked"),
      ),
    )
    .limit(1);
  if (claim && claim.memberId !== ctx.memberId) {
    return { ok: false, error: "Certificatul este deja conectat de alt medic din cabinet." };
  }

  const [names] = await db1
    .select({ memberName: members.displayName, practiceName: practices.name })
    .from(members)
    .innerJoin(practices, eq(practices.id, members.practiceId))
    .where(eq(members.id, ctx.memberId))
    .limit(1);

  const job = await createJob(
    ctx,
    input.deviceId,
    "prove",
    {
      thumbprint: input.thumbprint,
      challenge: randomBytes(32).toString("base64"),
      memberName: names?.memberName ?? "",
      practiceName: names?.practiceName ?? "",
    },
    PROVE_TTL_MS,
  );
  const delivered = await dispatchJob(job);
  return { ok: true, jobId: job.id, delivered };
}

export type JobStatus = {
  status: "pending" | "dispatched" | "succeeded" | "failed" | "expired";
  errorCode: string | null;
};

/** The caller's own job only. Expires it on read when its time is up. */
export async function getJobStatusForContext(
  ctx: PracticeContext,
  jobId: string,
): Promise<JobStatus | null> {
  const [job] = await db1
    .select({ status: agentJob.status, errorCode: agentJob.errorCode, expiresAt: agentJob.expiresAt })
    .from(agentJob)
    .where(
      and(eq(agentJob.id, jobId), eq(agentJob.practiceId, ctx.practiceId), eq(agentJob.requestedBy, ctx.memberId)),
    )
    .limit(1);
  if (!job) return null;
  if ((job.status === "pending" || job.status === "dispatched") && job.expiresAt.getTime() < Date.now()) {
    await finishJob(jobId, "expired", null, "timeout");
    return { status: "expired", errorCode: "timeout" };
  }
  return { status: job.status as JobStatus["status"], errorCode: job.errorCode };
}

// ── Hub callback ──────────────────────────────────────────────────────────

export const callbackSchema = z.union([
  z.object({
    deviceId: z.uuid(),
    event: z.enum(["connected", "disconnected"]),
    agentVersion: z.string().max(32).optional(),
    licenceSet: z.boolean().optional(),
  }),
  z.object({
    deviceId: z.uuid(),
    jobId: z.uuid(),
    ok: z.boolean(),
    result: z.record(z.string(), z.unknown()).optional(),
    error: z.object({ code: z.string().max(32), message: z.string().max(500).optional() }).optional(),
  }),
]);

export async function handleHubCallback(
  input: z.infer<typeof callbackSchema>,
): Promise<{ ok: boolean; reason?: string }> {
  if ("event" in input) {
    await db1
      .update(agentDevice)
      .set({
        online: input.event === "connected",
        lastSeenAt: new Date(),
        ...(input.agentVersion ? { agentVersion: input.agentVersion } : {}),
        ...(typeof input.licenceSet === "boolean" ? { licenceSet: input.licenceSet } : {}),
      })
      .where(and(eq(agentDevice.id, input.deviceId), eq(agentDevice.status, "active")));
    return { ok: true };
  }

  const [job] = await db1
    .select()
    .from(agentJob)
    .where(and(eq(agentJob.id, input.jobId), eq(agentJob.deviceId, input.deviceId)))
    .limit(1);
  if (!job) return { ok: false, reason: "unknown_job" };
  if (job.status !== "pending" && job.status !== "dispatched") return { ok: false, reason: "closed" };
  if (job.expiresAt.getTime() < Date.now()) {
    await finishJob(job.id, "expired", null, "timeout");
    return { ok: false, reason: "expired" };
  }
  const device = await activeDevice(job.deviceId, job.practiceId);
  if (!device) {
    await finishJob(job.id, "failed", null, "device_revoked");
    return { ok: false, reason: "device_revoked" };
  }

  if (!input.ok) {
    await finishJob(job.id, "failed", null, input.error?.code ?? "internal");
    return { ok: true };
  }

  if (job.kind === "inventory") {
    const count = typeof input.result?.count === "number" ? input.result.count : null;
    await finishJob(job.id, "succeeded", { count }, null);
    return { ok: true };
  }

  if (job.kind === "cnas_call") {
    await finishJob(job.id, "succeeded", {}, null);
    return { ok: true };
  }

  if (job.kind === "prove") {
    const outcome = await completeProof(job, input.result ?? {});
    return outcome;
  }
  await finishJob(job.id, "failed", null, "unsupported");
  return { ok: false, reason: "unsupported" };
}

async function completeProof(
  job: typeof agentJob.$inferSelect,
  result: Record<string, unknown>,
): Promise<{ ok: boolean; reason?: string }> {
  const payload = job.payload as { thumbprint: string; challenge: string };
  const signature = typeof result.signature === "string" ? result.signature : "";
  const der = typeof result.certificate === "string" ? result.certificate : "";

  let parsed;
  try {
    parsed = parseCertificate(der);
  } catch {
    await finishJob(job.id, "failed", null, "proof_invalid");
    return { ok: false, reason: "proof_invalid" };
  }
  if (
    parsed.thumbprint !== payload.thumbprint ||
    !verifyProof(parsed.derB64, job.id, payload.challenge, signature) ||
    !job.requestedBy
  ) {
    await finishJob(job.id, "failed", null, "proof_invalid");
    return { ok: false, reason: "proof_invalid" };
  }

  const memberId = job.requestedBy;
  const validTo = parsed.validTo;
  const status =
    validTo.getTime() < Date.now()
      ? "expired"
      : validTo.getTime() - Date.now() < EXPIRING_DAYS * 86_400_000
        ? "expiring"
        : "active";
  const day = (d: Date) => d.toISOString().slice(0, 10);

  const claimed = await db1.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: signingCredential.id, memberId: signingCredential.memberId })
      .from(signingCredential)
      .where(
        and(
          eq(signingCredential.practiceId, job.practiceId),
          eq(signingCredential.thumbprintSha256, parsed.thumbprint),
        ),
      )
      .for("update")
      .limit(1);
    if (existing && existing.memberId && existing.memberId !== memberId) return false;
    const values = {
      memberId,
      provider: providerFromIssuer(parsed.issuer),
      credentialType: "agent",
      certificateSerial: parsed.serial,
      certificateSubject: parsed.subjectCn ?? parsed.subject,
      issuer: parsed.issuerCn ?? parsed.issuer,
      validFrom: day(parsed.validFrom),
      validTo: day(validTo),
      provenAt: new Date(),
      deviceId: job.deviceId,
      status,
    };
    if (existing) {
      await tx.update(signingCredential).set(values).where(eq(signingCredential.id, existing.id));
    } else {
      await tx.insert(signingCredential).values({
        practiceId: job.practiceId,
        thumbprintSha256: parsed.thumbprint,
        purposes: ["cnas_tls", "cnas_cms"],
        ...values,
      });
    }
    return true;
  });
  if (!claimed) {
    await finishJob(job.id, "failed", null, "claimed_by_other");
    return { ok: false, reason: "claimed_by_other" };
  }
  // The signature itself is not kept: it proved possession once, that's all.
  await finishJob(job.id, "succeeded", { thumbprint: parsed.thumbprint }, null);
  return { ok: true };
}

// ── Expiry (Inngest, daily) ───────────────────────────────────────────────

export type ExpiryNotice = {
  practiceId: string;
  credentialId: string;
  subject: string | null;
  validTo: string;
  daysLeft: number;
};

/**
 * Move credentials to expiring/expired by date and return the ones that just
 * crossed a warning threshold (45 or 15 days left, or lapsed yesterday) so the caller can
 * notify. Idempotent per day.
 */
export async function sweepCredentialExpiry(today: Date = new Date()): Promise<ExpiryNotice[]> {
  const day = today.toISOString().slice(0, 10);
  await db1.execute(sql`
    update tier1.signing_credential
       set status = 'expired'
     where status in ('active','expiring') and valid_to is not null and valid_to < ${day}::date
  `);
  await db1.execute(sql`
    update tier1.signing_credential
       set status = 'expiring'
     where status = 'active' and valid_to is not null
       and valid_to <= (${day}::date + ${EXPIRING_DAYS}::int)
  `);
  const rows = (await db1.execute(sql`
    select id, practice_id, certificate_subject, valid_to::text as valid_to,
           (valid_to - ${day}::date) as days_left
      from tier1.signing_credential
     where status in ('expiring','expired') and valid_to is not null
       and (valid_to - ${day}::date) in (${EXPIRING_DAYS}::int, 15, -1)
  `)) as unknown as {
    id: string;
    practice_id: string;
    certificate_subject: string | null;
    valid_to: string;
    days_left: number;
  }[];
  return rows.map((r) => ({
    practiceId: r.practice_id,
    credentialId: r.id,
    subject: r.certificate_subject,
    validTo: r.valid_to,
    daysLeft: Number(r.days_left),
  }));
}

// ── internals ─────────────────────────────────────────────────────────────

export async function activeDevice(deviceId: string, practiceId: string) {
  const [device] = await db1
    .select({ id: agentDevice.id, practiceId: agentDevice.practiceId })
    .from(agentDevice)
    .where(
      and(eq(agentDevice.id, deviceId), eq(agentDevice.practiceId, practiceId), eq(agentDevice.status, "active")),
    )
    .limit(1);
  return device ?? null;
}

export type AgentJobKind = "inventory" | "prove" | "cnas_call";

/** Create a job and hand it to the hub; false when the computer is offline. */
export async function createAndDispatchJob(
  ctx: PracticeContext,
  deviceId: string,
  kind: AgentJobKind,
  payload: Record<string, unknown>,
  ttlMs: number,
): Promise<{ jobId: string; delivered: boolean }> {
  const job = await createJob(ctx, deviceId, kind, payload, ttlMs);
  const delivered = await dispatchJob(job);
  return { jobId: job.id, delivered };
}

async function createJob(
  ctx: PracticeContext,
  deviceId: string,
  kind: AgentJobKind,
  payload: Record<string, unknown>,
  ttlMs: number,
) {
  const [job] = await db1
    .insert(agentJob)
    .values({
      practiceId: ctx.practiceId,
      deviceId,
      requestedBy: ctx.memberId,
      kind,
      payload,
      expiresAt: new Date(Date.now() + ttlMs),
    })
    .returning();
  return job;
}

async function dispatchJob(job: typeof agentJob.$inferSelect): Promise<boolean> {
  const delivered = await dispatchToAgent(job.deviceId, {
    id: job.id,
    kind: job.kind,
    payload: job.payload as Record<string, unknown>,
  });
  if (delivered) {
    await db1
      .update(agentJob)
      .set({ status: "dispatched" })
      .where(and(eq(agentJob.id, job.id), eq(agentJob.status, "pending")));
  } else {
    await finishJob(job.id, "failed", null, "offline");
  }
  return delivered;
}

async function finishJob(
  jobId: string,
  status: "succeeded" | "failed" | "expired",
  result: Record<string, unknown> | null,
  errorCode: string | null,
) {
  await db1
    .update(agentJob)
    .set({ status, result, errorCode, completedAt: new Date() })
    .where(and(eq(agentJob.id, jobId), inArray(agentJob.status, ["pending", "dispatched"])));
}
