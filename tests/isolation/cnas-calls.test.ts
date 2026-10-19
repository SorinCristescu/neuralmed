import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";

import {
  fetchRequestForDevice,
  getSubmissionForContext,
  recordResponseForDevice,
  startInsuranceCheckForContext,
  startReferralCheckForContext,
} from "@/features/cnas/server/calls";
import type { PracticeContext } from "@/lib/auth/context";
import { escapeXml } from "@/lib/cnas/soap";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { agentDevice, members, signingCredential } from "@/lib/db/tier1/schema";

// 0085 — CNAS calls through a clinic computer (docs/cnas-agent-protocol.md §10).
//
//   🔴 patient data only in tier2; the request is fetched once, by the
//      computer it was sent to, for the physician who asked
//   🔴 another physician never sees the call or its answer
//   preconditions (contract, certificate, computer on, licence key) are
//      explained before anything is sent

const WEIGHTS = [2, 7, 9, 1, 4, 6, 3, 5, 8, 2, 7, 9];
function cnpWithChecksum(first12: string): string {
  const sum = WEIGHTS.reduce((acc, w, i) => acc + w * Number(first12[i]), 0);
  return first12 + String(sum % 11 === 10 ? 1 : sum % 11);
}
// CNPs are unique across tier2.patients, so each run gets its own.
const CNP = cnpWithChecksum("1800101" + String(Math.floor(Math.random() * 100000)).padStart(5, "0"));

const fixture = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../fixtures/cnas/${name}`, import.meta.url)), "utf8");
function soapReturn(op: string, inner: string): string {
  return (
    `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"><soapenv:Body>` +
    `<ns1:${op}Response xmlns:ns1="urn:x"><${op}Return>${escapeXml(inner)}</${op}Return>` +
    `</ns1:${op}Response></soapenv:Body></soapenv:Envelope>`
  );
}

const practiceId = randomUUID();
const patientId = randomUUID();
let doctor: PracticeContext;
let colleague: PracticeContext;
let deviceId = "";
let otherDeviceId = "";

async function member(role: "physician", name: string) {
  const [row] = await db1
    .insert(members)
    .values({ practiceId, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role, displayName: name })
    .returning({ id: members.id });
  return { practiceId, memberId: row.id, isAdmin: false, clinicalRole: role } as PracticeContext;
}

async function device(online: boolean, licenceSet: boolean) {
  const [row] = await db1
    .insert(agentDevice)
    .values({
      practiceId,
      name: `PC ${randomUUID().slice(0, 4)}`,
      platform: "windows",
      publicKey: Buffer.from(randomUUID().replace(/-/g, ""), "hex").toString("base64") + "AAAAAAAAAAAAAAAAAAAAAA==",
      online,
      licenceSet,
    })
    .returning({ id: agentDevice.id });
  return row.id;
}

beforeAll(async () => {
  process.env.AGENT_HUB_URL = "https://hub.test";
  process.env.AGENT_HUB_SECRET = "h".repeat(32);
  vi.stubGlobal("fetch", vi.fn(async () => new Response('{"delivered":true}', { status: 200 })));

  await db1.execute(sql`
    INSERT INTO tier1.practices (id, clerk_org_id, name, specialty, cnas_contracted, cnas_details)
    VALUES (${practiceId}, ${"org_cnas_" + practiceId.slice(0, 8)}, 'Cabinet CNAS', 'cardiologie', true,
            ${JSON.stringify({ cui: "RO12345678", casCode: "CJ", contractNumber: "1", contractType: "ambulatoriu_clinic", environment: "test" })}::jsonb)
  `);
  doctor = await member("physician", "Dr. CNAS");
  colleague = await member("physician", "Dr. Coleg");
  deviceId = await device(true, true);
  otherDeviceId = await device(true, true);

  await db1.insert(signingCredential).values({
    practiceId,
    memberId: doctor.memberId,
    provider: "certsign",
    credentialType: "agent",
    thumbprintSha256: "a".repeat(64),
    validFrom: "2026-01-01",
    validTo: "2030-01-01",
    status: "active",
    provenAt: new Date(),
    deviceId,
    purposes: ["cnas_tls", "cnas_cms"],
  });

  await runWithPracticeContext(doctor, (tx) =>
    tx.execute(sql`
      INSERT INTO tier2.patients (id, full_name, created_by_practice_id, cnp, cnp_valid)
      VALUES (${patientId}, 'Ion Popescu', ${practiceId}, ${CNP}, true)
    `),
  );
});

describe("0085 — insured-status check", () => {
  it("🔴 runs end to end: request fetched once by its computer, answer parsed", async () => {
    const started = await startInsuranceCheckForContext(doctor, { patientId });
    expect(started).toMatchObject({ ok: true, delivered: true });
    if (!started.ok) return;

    // Another computer of the same cabinet cannot fetch it.
    expect(
      await fetchRequestForDevice({ deviceId: otherDeviceId, practiceId }, started.submissionId),
    ).toBeNull();

    const req = await fetchRequestForDevice({ deviceId, practiceId }, started.submissionId);
    expect(req).toMatchObject({
      service: "SiuiInsuredWS",
      url: "https://testsiui.siui.ro/svapntws/services/SiuiInsuredWS",
      ocspUrl: "https://testsiui.siui.ro/OCSP/validator",
      username: "12345678_CJ",
      thumbprint: "a".repeat(64),
    });
    expect(req?.envelope).toContain(`>${CNP}</pid>`);
    // A second fetch (replay) gets nothing.
    expect(await fetchRequestForDevice({ deviceId, practiceId }, started.submissionId)).toBeNull();

    const ok = await recordResponseForDevice({ deviceId, practiceId }, started.submissionId, {
      httpStatus: 200,
      body: soapReturn("getInsured", fixture("insured-ok.xml")),
      durationMs: 420,
    });
    expect(ok).toBe(true);

    const view = await getSubmissionForContext(doctor, started.submissionId);
    expect(view).toMatchObject({
      status: "answered",
      operation: "getInsured",
      errorCode: null,
      result: { ok: true, status: "insured", cid: "12345678901234567890" },
    });

    // 🔴 The colleague sees nothing; the answer can't be written twice.
    expect(await getSubmissionForContext(colleague, started.submissionId)).toBeNull();
    expect(
      await recordResponseForDevice({ deviceId, practiceId }, started.submissionId, {
        httpStatus: 200,
        body: soapReturn("getInsured", fixture("insured-not.xml")),
      }),
    ).toBe(false);
  });

  it("records CNAS refusals and faults as failures with a reason", async () => {
    for (const [response, code] of [
      [{ httpStatus: 401, body: "" }, "cnas_unauthorized"],
      [{ httpStatus: 403, body: "" }, "cnas_forbidden"],
      [{ transportError: { code: "tls" } }, "transport_tls"],
      [
        {
          httpStatus: 500,
          body:
            `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"><soapenv:Body>` +
            `<soapenv:Fault><faultcode>x</faultcode><faultstring>CNP invalid</faultstring></soapenv:Fault>` +
            `</soapenv:Body></soapenv:Envelope>`,
        },
        "cnas_fault",
      ],
    ] as const) {
      const started = await startInsuranceCheckForContext(doctor, { patientId });
      if (!started.ok) throw new Error(started.error);
      await fetchRequestForDevice({ deviceId, practiceId }, started.submissionId);
      await recordResponseForDevice({ deviceId, practiceId }, started.submissionId, response);
      const view = await getSubmissionForContext(doctor, started.submissionId);
      expect(view).toMatchObject({ status: "failed", errorCode: code });
    }
  });

  it("🔴 the request body never reaches the job queue or the hub", async () => {
    const started = await startInsuranceCheckForContext(doctor, { patientId });
    if (!started.ok) throw new Error(started.error);
    const jobs = (await db1.execute(sql`
      select payload::text as p from tier1.agent_job where payload->>'requestId' = ${started.submissionId}
    `)) as unknown as { p: string }[];
    expect(jobs).toHaveLength(1);
    expect(jobs[0].p).not.toContain(CNP);
    const hubCalls = (globalThis.fetch as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls;
    expect(hubCalls.some(([, init]) => String(init?.body ?? "").includes(CNP))).toBe(false);
  });
});

describe("0085 — preconditions are explained before anything is sent", () => {
  it("a physician without a connected certificate is told what to do", async () => {
    const r = await startInsuranceCheckForContext(colleague, { patientId });
    expect(r).toMatchObject({ ok: false, code: "no_certificate" });
  });

  it("an offline computer or a missing licence key blocks the call", async () => {
    await db1.update(agentDevice).set({ online: false }).where(eq(agentDevice.id, deviceId));
    expect(await startInsuranceCheckForContext(doctor, { patientId })).toMatchObject({
      ok: false,
      code: "computer_offline",
    });
    await db1.update(agentDevice).set({ online: true, licenceSet: false }).where(eq(agentDevice.id, deviceId));
    expect(await startInsuranceCheckForContext(doctor, { patientId })).toMatchObject({
      ok: false,
      code: "licence_missing",
    });
    await db1.update(agentDevice).set({ licenceSet: true }).where(eq(agentDevice.id, deviceId));
  });
});

describe("0085 — incoming referral", () => {
  it("looks up a referral and judges the match", async () => {
    const started = await startReferralCheckForContext(doctor, {
      patientId,
      kind: "clinic",
      serial: "cjcas",
      number: "0001234",
      stencil: "c12345",
    });
    if (!started.ok) throw new Error(started.error);
    const req = await fetchRequestForDevice({ deviceId, practiceId }, started.submissionId);
    expect(req?.service).toBe("SiuiValidateWS");
    expect(req?.envelope).toContain("<ns1:getClinicReferral");

    const body = fixture("referral-ok.xml").replace('personPID="1800101221144"', `personPID="${CNP}"`);
    await recordResponseForDevice({ deviceId, practiceId }, started.submissionId, {
      httpStatus: 200,
      body: soapReturn("getClinicReferral", body),
    });
    const view = await getSubmissionForContext(doctor, started.submissionId);
    expect(view).toMatchObject({
      status: "answered",
      result: { ok: true, valid: true, referral: { stencilNo: "C12345", diagnostic: "I10" } },
    });
  });

  it("requires all identifiers before calling", async () => {
    const r = await startReferralCheckForContext(doctor, {
      patientId,
      kind: "clinic",
      serial: "",
      number: "1",
      stencil: "C12345",
    });
    expect(r).toMatchObject({ ok: false, code: "invalid_request" });
  });
});
