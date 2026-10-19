import { X509Certificate, createPrivateKey, generateKeyPairSync, randomUUID, sign } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { agentPki } from "../helpers/agent-pki";

import {
  authenticateAgent,
  createPairingCodeForContext,
  getJobStatusForContext,
  getMyCertificatesForContext,
  handleHubCallback,
  issueSessionToken,
  listDevicesForContext,
  redeemPairingCode,
  replaceInventory,
  revokeDeviceForContext,
  startProofForContext,
  sweepCredentialExpiry,
} from "@/features/agent/server/core";
import { proofMessage, sessionMessage, sha256Hex } from "@/lib/agent/crypto";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { agentJob, agentPairingCode, members, signingCredential } from "@/lib/db/tier1/schema";

// 0084 — workstation agents (docs/cnas-agent-protocol.md).
//
//   🔴 a pairing code works once, for 10 minutes, and only for its practice
//   🔴 a revoked device gets no token and can't report anything
//   🔴 a certificate becomes a physician's credential ONLY with a valid proof
//      signed by its key, on a job that physician started
//   🔴 one practice never sees another practice's devices or certificates

const fixture = agentPki;
const certDer = new X509Certificate(fixture("test-rsa.cert.pem")).raw.toString("base64");
const certKey = createPrivateKey(fixture("test-rsa.key.pem"));
const thumbprint = sha256Hex(Buffer.from(certDer, "base64"));

const practiceA = randomUUID();
const practiceB = randomUUID();
let admin: PracticeContext;
let doctor: PracticeContext;
let colleague: PracticeContext;
let outsider: PracticeContext;

function newDeviceKey() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const raw = publicKey.export({ format: "der", type: "spki" }).subarray(12).toString("base64");
  return { raw, privateKey };
}

async function pairDevice(ctx: PracticeContext) {
  const created = await createPairingCodeForContext(ctx);
  if (!created.ok) throw new Error(created.error);
  const key = newDeviceKey();
  const paired = await redeemPairingCode({
    code: created.code,
    publicKey: key.raw,
    name: `PC ${randomUUID().slice(0, 4)}`,
    platform: "windows",
  });
  if (!paired.ok) throw new Error("pairing failed");
  return { deviceId: paired.deviceId, key, code: created.code };
}

function sessionFor(deviceId: string, key: ReturnType<typeof newDeviceKey>, ts = Date.now()) {
  const nonce = randomUUID();
  const signature = sign(null, Buffer.from(sessionMessage(deviceId, ts, nonce)), key.privateKey).toString(
    "base64",
  );
  return issueSessionToken({ deviceId, ts, nonce, signature });
}

async function member(practiceId: string, role: "physician" | "none", isAdmin: boolean, name: string) {
  const [row] = await db1
    .insert(members)
    .values({
      practiceId,
      clerkUserId: `user_${randomUUID().slice(0, 12)}`,
      role,
      displayName: name,
      ...(isAdmin ? { isAdmin: true } : {}),
    })
    .returning({ id: members.id });
  return {
    practiceId,
    memberId: row.id,
    isAdmin,
    clinicalRole: role,
  } as PracticeContext;
}

beforeAll(async () => {
  process.env.AGENT_JWT_SECRET = "t".repeat(32);
  process.env.AGENT_HUB_URL = "https://hub.test";
  process.env.AGENT_HUB_SECRET = "h".repeat(32);
  // The hub is a separate service; here every dispatch "reaches" the agent.
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ delivered: true }), { status: 200 })),
  );

  for (const [id, name] of [
    [practiceA, "Cabinet Agent A"],
    [practiceB, "Cabinet Agent B"],
  ]) {
    await db1.execute(sql`
      INSERT INTO tier1.practices (id, clerk_org_id, name, specialty)
      VALUES (${id}, ${"org_agent_" + id.slice(0, 8)}, ${name}, 'cardiologie')
      ON CONFLICT (id) DO NOTHING
    `);
  }
  admin = await member(practiceA, "none", true, "Admin A");
  doctor = await member(practiceA, "physician", false, "Dr. Agent");
  colleague = await member(practiceA, "physician", false, "Dr. Coleg");
  outsider = await member(practiceB, "physician", true, "Dr. Altundeva");
});

afterAll(() => {
  vi.unstubAllGlobals();
});

describe("0084 — pairing", () => {
  it("an admin or a physician can create a pairing code", async () => {
    expect((await createPairingCodeForContext(admin)).ok).toBe(true);
    expect((await createPairingCodeForContext(doctor)).ok).toBe(true);
  });

  it("🔴 a code works exactly once", async () => {
    const { code } = await pairDevice(admin);
    const again = await redeemPairingCode({
      code,
      publicKey: newDeviceKey().raw,
      name: "PC 2",
      platform: "darwin",
    });
    expect(again).toEqual({ ok: false, status: 410 });
  });

  it("🔴 an expired code is refused", async () => {
    const created = await createPairingCodeForContext(admin);
    if (!created.ok) throw new Error();
    await db1
      .update(agentPairingCode)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(agentPairingCode.codeHash, sha256Hex(created.code.replace("-", ""))));
    const result = await redeemPairingCode({
      code: created.code,
      publicKey: newDeviceKey().raw,
      name: "PC",
      platform: "windows",
    });
    expect(result.ok).toBe(false);
  });

  it("🔴 a device lands in the practice that issued the code, and only there", async () => {
    const { deviceId } = await pairDevice(admin);
    const mine = await listDevicesForContext(admin);
    const theirs = await listDevicesForContext(outsider);
    expect(mine?.map((d) => d.id)).toContain(deviceId);
    expect(theirs?.map((d) => d.id)).not.toContain(deviceId);
  });
});

describe("0084 — sessions and revocation", () => {
  it("issues a token for a correctly signed, fresh request", async () => {
    const { deviceId, key } = await pairDevice(admin);
    const session = await sessionFor(deviceId, key);
    if (!session.ok) throw new Error(session.error);
    const device = await authenticateAgent(`Bearer ${session.token}`);
    expect(device).toEqual({ deviceId, practiceId: practiceA });
  });

  it("tells a genuine device its clock is off, without treating it as revoked", async () => {
    const { deviceId, key } = await pairDevice(admin);
    const skewed = await sessionFor(deviceId, key, Date.now() - 120_000);
    expect(skewed).toMatchObject({ ok: false, error: "clock_skew" });
    if (skewed.ok || skewed.error !== "clock_skew") throw new Error();
    // The agent corrects with the server's time and gets in.
    expect((await sessionFor(deviceId, key, skewed.serverTime)).ok).toBe(true);
  });

  it("🔴 another key gets plain unauthorized, even with a skewed clock", async () => {
    const { deviceId } = await pairDevice(admin);
    expect(await sessionFor(deviceId, newDeviceKey())).toEqual({ ok: false, error: "unauthorized" });
    expect(await sessionFor(deviceId, newDeviceKey(), Date.now() - 120_000)).toEqual({
      ok: false,
      error: "unauthorized",
    });
  });

  it("🔴 a revoked device gets no token and its old token stops working", async () => {
    const { deviceId, key } = await pairDevice(admin);
    const before = await sessionFor(deviceId, key);
    expect(await revokeDeviceForContext(outsider, deviceId)).toMatchObject({ ok: false });
    expect(await revokeDeviceForContext(admin, deviceId)).toEqual({ ok: true });
    expect(await sessionFor(deviceId, key)).toEqual({ ok: false, error: "unauthorized" });
    if (!before.ok) throw new Error();
    expect(await authenticateAgent(`Bearer ${before.token}`)).toBeNull();
  });
});

describe("0084 — certificate claim (prove)", () => {
  let deviceId = "";

  beforeAll(async () => {
    const paired = await pairDevice(admin);
    deviceId = paired.deviceId;
    const report = await replaceInventory(
      { deviceId, practiceId: practiceA },
      {
        certificates: [
          { der: certDer, source: "pkcs11", tokenLabel: "eToken" },
          { der: Buffer.from("x".repeat(120)).toString("base64"), source: "pkcs11" },
        ],
      },
    );
    // The garbage slot is skipped, the real certificate kept.
    expect(report).toEqual({ accepted: 1 });
  });

  async function prove(ctx: PracticeContext, signWith = certKey, jobDevice?: string) {
    const started = await startProofForContext(ctx, { deviceId, thumbprint });
    if (!started.ok) return { started, outcome: null };
    const [job] = await db1.select().from(agentJob).where(eq(agentJob.id, started.jobId));
    const challenge = (job.payload as { challenge: string }).challenge;
    const signature = sign("sha256", Buffer.from(proofMessage(job.id, challenge)), signWith).toString(
      "base64",
    );
    const outcome = await handleHubCallback({
      deviceId: jobDevice ?? deviceId,
      jobId: job.id,
      ok: true,
      result: { signature, certificate: certDer },
    });
    return { started, outcome, jobId: job.id };
  }

  it("🔴 a proof signed by another key creates nothing", async () => {
    const other = createPrivateKey(fixture("test-ec.key.pem"));
    const { outcome, jobId } = await prove(doctor, other);
    expect(outcome).toEqual({ ok: false, reason: "proof_invalid" });
    expect(await getJobStatusForContext(doctor, jobId!)).toEqual({
      status: "failed",
      errorCode: "proof_invalid",
    });
    const rows = await db1
      .select()
      .from(signingCredential)
      .where(and(eq(signingCredential.practiceId, practiceA), eq(signingCredential.thumbprintSha256, thumbprint)));
    expect(rows).toHaveLength(0);
  });

  it("🔴 a result from a different device is not accepted", async () => {
    const { outcome } = await prove(doctor, certKey, randomUUID());
    expect(outcome).toEqual({ ok: false, reason: "unknown_job" });
  });

  it("a valid proof makes the certificate the physician's active credential", async () => {
    const { outcome, jobId } = await prove(doctor);
    expect(outcome).toEqual({ ok: true });
    expect(await getJobStatusForContext(doctor, jobId!)).toEqual({ status: "succeeded", errorCode: null });

    const [cred] = await db1
      .select()
      .from(signingCredential)
      .where(and(eq(signingCredential.practiceId, practiceA), eq(signingCredential.thumbprintSha256, thumbprint)));
    expect(cred).toMatchObject({
      memberId: doctor.memberId,
      credentialType: "agent",
      deviceId,
      status: "active",
    });
    expect(cred.provenAt).not.toBeNull();

    const view = await getMyCertificatesForContext(doctor);
    expect(view?.options.find((o) => o.thumbprint === thumbprint)?.claimedBy).toBe("mine");
    expect(view?.credentials).toHaveLength(1);
  });

  it("🔴 a colleague cannot claim a certificate that is already someone's", async () => {
    const result = await startProofForContext(colleague, { deviceId, thumbprint });
    expect(result.ok).toBe(false);
    const view = await getMyCertificatesForContext(colleague);
    expect(view?.options.find((o) => o.thumbprint === thumbprint)?.claimedBy).toBe("other");
  });

  it("🔴 a job is visible only to the physician who started it", async () => {
    const started = await startProofForContext(doctor, { deviceId, thumbprint });
    if (!started.ok) throw new Error(started.error);
    expect(await getJobStatusForContext(colleague, started.jobId)).toBeNull();
    expect(await getJobStatusForContext(outsider, started.jobId)).toBeNull();
  });

  it("🔴 another practice cannot see or use this workstation's certificates", async () => {
    const view = await getMyCertificatesForContext(outsider);
    expect(view?.options.map((o) => o.thumbprint)).not.toContain(thumbprint);
    const result = await startProofForContext(outsider, { deviceId, thumbprint });
    expect(result.ok).toBe(false);
  });

  it("only physicians claim certificates", async () => {
    expect(await getMyCertificatesForContext(admin)).toBeNull();
    expect((await startProofForContext(admin, { deviceId, thumbprint })).ok).toBe(false);
  });
});

describe("certificate expiry sweep", () => {
  it("moves credentials by date and flags the 45/15-day and lapsed ones", async () => {
    const today = new Date("2031-01-01T08:00:00Z");
    const plus = (days: number) =>
      new Date(today.getTime() + days * 86_400_000).toISOString().slice(0, 10);
    const ids: Record<string, string> = {};
    for (const [label, days] of [
      ["in45", 45],
      ["in15", 15],
      ["in100", 100],
      ["lapsed", -1],
    ] as const) {
      const [row] = await db1
        .insert(signingCredential)
        .values({
          practiceId: practiceB,
          credentialType: "agent",
          provider: "certsign",
          thumbprintSha256: sha256Hex(randomUUID()),
          validFrom: "2030-01-01",
          validTo: plus(days),
          status: "active",
        })
        .returning({ id: signingCredential.id });
      ids[label] = row.id;
    }

    const notices = await sweepCredentialExpiry(today);
    const mine = notices.filter((n) => n.practiceId === practiceB);
    expect(mine.map((n) => n.daysLeft).sort((a, b) => a - b)).toEqual([-1, 15, 45]);

    const status = async (id: string) =>
      (await db1.select({ s: signingCredential.status }).from(signingCredential).where(eq(signingCredential.id, id)))[0].s;
    expect(await status(ids.in45)).toBe("expiring");
    expect(await status(ids.in15)).toBe("expiring");
    expect(await status(ids.in100)).toBe("active");
    expect(await status(ids.lapsed)).toBe("expired");
  });
});

describe("0084 — physicians add their own computers", () => {
  it("a physician who is not admin can add a computer, and sees only their own", async () => {
    const { deviceId } = await pairDevice(doctor);
    const mine = await listDevicesForContext(doctor, "mine");
    expect(mine?.map((d) => d.id)).toContain(deviceId);
    // ...but not the cabinet-wide list, which stays admin-only.
    expect(await listDevicesForContext(doctor, "all")).toBeNull();
    // A colleague does not see it in their own list; the admin sees it.
    expect((await listDevicesForContext(colleague, "mine"))?.map((d) => d.id)).not.toContain(deviceId);
    expect((await listDevicesForContext(admin, "all"))?.map((d) => d.id)).toContain(deviceId);
  });

  it("🔴 a physician disconnects only computers they added; the admin any", async () => {
    const { deviceId } = await pairDevice(doctor);
    expect((await revokeDeviceForContext(colleague, deviceId)).ok).toBe(false);
    expect((await revokeDeviceForContext(doctor, deviceId)).ok).toBe(true);

    const second = await pairDevice(doctor);
    expect((await revokeDeviceForContext(admin, second.deviceId)).ok).toBe(true);
  });

  it("🔴 staff who are neither admin nor physician cannot add computers", async () => {
    const staff = await member(practiceA, "none", false, "Recepție");
    expect((await createPairingCodeForContext(staff)).ok).toBe(false);
    expect(await listDevicesForContext(staff, "mine")).toBeNull();
  });
});
