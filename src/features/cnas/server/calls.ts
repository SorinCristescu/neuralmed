import "server-only";

import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";

import {
  activeDevice,
  createAndDispatchJob,
  type AuthenticatedDevice,
} from "@/features/agent/server/core";
import { cnasDetailsSchema } from "@/features/cnas/details-schema";
import { isPhysician } from "@/lib/auth/capabilities";
import type { PracticeContext } from "@/lib/auth/context";
import {
  cnasUsername,
  ocspUrl,
  portForProvider,
  serviceUrl,
  type CnasEnvironment,
  type CnasService,
} from "@/lib/cnas/endpoints";
import { getInsuredEnvelope, parseGetInsuredResponse } from "@/lib/cnas/insured";
import {
  getReferralEnvelope,
  parseGetReferralResponse,
  type ReferralKind,
  type ReferralQuery,
} from "@/lib/cnas/referral";
import { isValidCnp } from "@/lib/cnp";
import { simulateCnas } from "@/lib/cnas/simulator";
import { isDemo } from "@/lib/demo/mode";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { agentDevice, agentJob, members, practices, signingCredential } from "@/lib/db/tier1/schema";

// CNAS calls, App side (docs/cnas-agent-protocol.md §10). P2: insured status
// and incoming-referral lookup.
//
// Flow: a physician asks → we build the SOAP envelope and store it in
// tier2.cnas_submission → an agent_job { requestId } goes to the computer
// that holds the physician's certificate → the agent fetches the envelope,
// calls CNAS with mTLS, posts the raw response back → we parse it and the UI,
// polling, shows the result.
//
// Nothing here talks to CNAS. Patient data stays in tier2 and the agent's TLS
// channel; the hub and agent_job see only the request id.

const CALL_TTL_MS = 3 * 60_000;

/** Placeholder credential/device ids for simulated (demo) calls. */
const DEMO_ZERO_UUID = "00000000-0000-0000-0000-000000000000";

type Operation = "getInsured" | "getClinicReferral" | "getLabReferral";

const SERVICE: Record<Operation, CnasService> = {
  getInsured: "SiuiInsuredWS",
  getClinicReferral: "SiuiValidateWS",
  getLabReferral: "SiuiValidateWS",
};

export type CnasFail = { ok: false; code: CnasBlockCode; error: string };

export type CnasBlockCode =
  | "not_physician"
  | "not_contracted"
  | "no_certificate"
  | "computer_offline"
  | "licence_missing"
  | "invalid_cnp"
  | "patient_not_found"
  | "invalid_request";

// ── Preconditions ─────────────────────────────────────────────────────────

type Route = {
  /** Demo deployment: answered in-process by the CNAS simulator. */
  simulated?: true;
  environment: CnasEnvironment;
  username: string;
  credentialId: string;
  thumbprint: string;
  provider: string;
  deviceId: string;
};

/** Everything that must be true before a CNAS call can even be attempted. */
async function routeFor(ctx: PracticeContext): Promise<Route | CnasFail> {
  if (!isPhysician(ctx)) {
    return { ok: false, code: "not_physician", error: "Doar medicii interoghează CNAS." };
  }
  const [practice] = await db1
    .select({ contracted: practices.cnasContracted, details: practices.cnasDetails })
    .from(practices)
    .where(eq(practices.id, ctx.practiceId))
    .limit(1);
  const details = cnasDetailsSchema.safeParse(practice?.details ?? {});
  if (!practice?.contracted || !details.success || !details.data.cui || !details.data.casCode) {
    return {
      ok: false,
      code: "not_contracted",
      error: "Completați datele contractului CNAS (CUI, casa de asigurări) în Setări → CNAS și semnătură.",
    };
  }

  // Demo deployment: no clinic program, no token, no licence key. The CNAS
  // simulator answers (docs/plans/cabinet-demo.md §Step 6).
  if (isDemo()) {
    return {
      simulated: true,
      environment: "test",
      username: cnasUsername(details.data.cui, details.data.casCode),
      credentialId: DEMO_ZERO_UUID,
      thumbprint: "0".repeat(64),
      provider: "certsign",
      deviceId: DEMO_ZERO_UUID,
    };
  }

  const creds = await db1
    .select({
      id: signingCredential.id,
      thumbprint: signingCredential.thumbprintSha256,
      provider: signingCredential.provider,
      deviceId: signingCredential.deviceId,
      online: agentDevice.online,
      licenceSet: agentDevice.licenceSet,
    })
    .from(signingCredential)
    .innerJoin(agentDevice, eq(agentDevice.id, signingCredential.deviceId))
    .where(
      and(
        eq(signingCredential.practiceId, ctx.practiceId),
        eq(signingCredential.memberId, ctx.memberId),
        eq(signingCredential.credentialType, "agent"),
        inArray(signingCredential.status, ["active", "expiring"]),
        isNotNull(signingCredential.provenAt),
        eq(agentDevice.status, "active"),
      ),
    );
  if (creds.length === 0) {
    return {
      ok: false,
      code: "no_certificate",
      error: "Conectați-vă certificatul calificat din Profil → Certificatul meu.",
    };
  }
  // Prefer a computer that is on and has the licence key.
  const best =
    creds.find((c) => c.online && c.licenceSet) ?? creds.find((c) => c.online) ?? creds[0];
  if (!best.online) {
    return {
      ok: false,
      code: "computer_offline",
      error: "Calculatorul cu tokenul nu este pornit. Porniți programul NeuralMed pe el.",
    };
  }
  if (!best.licenceSet) {
    return {
      ok: false,
      code: "licence_missing",
      error:
        "Pe calculatorul cu tokenul lipsește cheia de activare CAS. Introduceți-o din programul NeuralMed → „Cheie de activare CAS…”.",
    };
  }
  return {
    environment: details.data.environment,
    username: cnasUsername(details.data.cui, details.data.casCode),
    credentialId: best.id,
    thumbprint: best.thumbprint!,
    provider: best.provider,
    deviceId: best.deviceId!,
  };
}

async function patientCnp(ctx: PracticeContext, patientId: string): Promise<string | null> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "patient.read", patientId, resourceTable: "tier2.patients", resourceId: patientId },
    async (tx) =>
      (await tx.execute(sql`
        select cnp from tier2.patients where id = ${patientId}
      `)) as unknown as { cnp: string | null }[],
  );
  if (rows.length === 0) return null;
  return rows[0].cnp ?? "";
}

// ── Start a call ──────────────────────────────────────────────────────────

async function startCall(
  ctx: PracticeContext,
  input: { patientId: string; operation: Operation; envelope: string; meta: Record<string, unknown> },
  route: Route,
): Promise<{ ok: true; submissionId: string; delivered: boolean }> {
  const port = portForProvider(route.provider);
  const submissionId = crypto.randomUUID();
  await runWithAuditedPracticeContext(
    ctx,
    {
      action: "cnas_submission.write",
      patientId: input.patientId,
      resourceTable: "tier2.cnas_submission",
      resourceId: submissionId,
    },
    (tx) =>
      tx.execute(sql`
        insert into tier2.cnas_submission
          (id, practice_id, patient_id, physician_id, credential_id, device_id, operation,
           environment, service_url, ocsp_url, cnas_username, request_envelope, request_meta,
           expires_at)
        values
          (${submissionId}, ${ctx.practiceId}, ${input.patientId}, ${ctx.memberId},
           ${route.credentialId}, ${route.deviceId}, ${input.operation}, ${route.environment},
           ${serviceUrl(route.environment, SERVICE[input.operation], port)},
           ${ocspUrl(route.environment, port)}, ${route.username}, ${input.envelope},
           ${JSON.stringify(input.meta)}::jsonb, ${new Date(Date.now() + CALL_TTL_MS).toISOString()}::timestamptz)
      `),
  );

  if (route.simulated) {
    await runWithAuditedPracticeContext(
      ctx,
      { action: "cnas_submission.write", resourceTable: "tier2.cnas_submission", resourceId: submissionId },
      (tx) =>
        tx.execute(sql`
          update tier2.cnas_submission set status = 'fetched', fetched_at = now(), environment = 'demo'
           where id = ${submissionId}
        `),
    );
    // A short, realistic pause, then the simulator's answer goes through the
    // same parsing path as a real CNAS response.
    await new Promise((r) => setTimeout(r, 800 + Math.floor(Math.random() * 700)));
    const started = Date.now();
    const simulated = simulateCnas(input.envelope);
    await applyCnasResponse(ctx, submissionId, { ...simulated, durationMs: Date.now() - started });
    return { ok: true, submissionId, delivered: true };
  }

  const { jobId, delivered } = await createAndDispatchJob(
    ctx,
    route.deviceId,
    "cnas_call",
    { requestId: submissionId },
    CALL_TTL_MS,
  );
  await runWithAuditedPracticeContext(
    ctx,
    { action: "cnas_submission.write", resourceTable: "tier2.cnas_submission", resourceId: submissionId },
    (tx) =>
      delivered
        ? tx.execute(sql`update tier2.cnas_submission set agent_job_id = ${jobId} where id = ${submissionId}`)
        : tx.execute(sql`
            update tier2.cnas_submission
               set agent_job_id = ${jobId}, status = 'failed', error_code = 'computer_offline',
                   answered_at = now()
             where id = ${submissionId}
          `),
  );
  return { ok: true, submissionId, delivered };
}

export async function startInsuranceCheckForContext(
  ctx: PracticeContext,
  input: { patientId: string; date?: Date },
): Promise<{ ok: true; submissionId: string; delivered: boolean } | CnasFail> {
  const route = await routeFor(ctx);
  if ("ok" in route) return route;
  const cnp = await patientCnp(ctx, input.patientId);
  if (cnp === null) return { ok: false, code: "patient_not_found", error: "Pacientul nu a fost găsit." };
  if (!isValidCnp(cnp)) {
    return { ok: false, code: "invalid_cnp", error: "Pacientul nu are un CNP valid în fișă." };
  }
  const date = input.date ?? new Date();
  return startCall(
    ctx,
    {
      patientId: input.patientId,
      operation: "getInsured",
      envelope: getInsuredEnvelope(cnp, date),
      meta: { requestDate: date.toISOString() },
    },
    route,
  );
}

export async function startReferralCheckForContext(
  ctx: PracticeContext,
  input: { patientId: string; kind: ReferralKind; serial: string; number: string; stencil: string },
): Promise<{ ok: true; submissionId: string; delivered: boolean } | CnasFail> {
  const serial = input.serial.trim();
  const number = input.number.trim();
  const stencil = input.stencil.trim().toUpperCase();
  if (!serial || !number || !/^[0-9A-Z]{1,10}$/.test(stencil)) {
    return {
      ok: false,
      code: "invalid_request",
      error: "Completați seria, numărul biletului și parafa medicului care l-a emis.",
    };
  }
  const route = await routeFor(ctx);
  if ("ok" in route) return route;
  const cnp = await patientCnp(ctx, input.patientId);
  if (cnp === null) return { ok: false, code: "patient_not_found", error: "Pacientul nu a fost găsit." };
  if (!isValidCnp(cnp)) {
    return { ok: false, code: "invalid_cnp", error: "Pacientul nu are un CNP valid în fișă." };
  }
  const query: ReferralQuery = { serial, number, cnp, stencil };
  return startCall(
    ctx,
    {
      patientId: input.patientId,
      operation: input.kind === "clinic" ? "getClinicReferral" : "getLabReferral",
      envelope: getReferralEnvelope(input.kind, query),
      // The CNP is in the envelope; meta keeps what is needed to judge a match.
      meta: { serial, number, stencil },
    },
    route,
  );
}

// ── Poll ──────────────────────────────────────────────────────────────────

export type SubmissionView = {
  status: "pending" | "fetched" | "answered" | "failed" | "expired";
  operation: Operation;
  result: unknown;
  errorCode: string | null;
  answeredAt: string | null;
};

export async function getSubmissionForContext(
  ctx: PracticeContext,
  submissionId: string,
): Promise<SubmissionView | null> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "cnas_submission.read", resourceTable: "tier2.cnas_submission", resourceId: submissionId },
    async (tx) => {
      // Expire on read, like agent jobs.
      await tx.execute(sql`
        update tier2.cnas_submission
           set status = 'expired', error_code = 'timeout', answered_at = now()
         where id = ${submissionId} and status in ('pending','fetched') and expires_at < now()
      `);
      return (await tx.execute(sql`
        select status, operation, result, error_code, answered_at
          from tier2.cnas_submission where id = ${submissionId}
      `)) as unknown as {
        status: SubmissionView["status"];
        operation: Operation;
        result: unknown;
        error_code: string | null;
        answered_at: Date | null;
      }[];
    },
  );
  const r = rows[0];
  if (!r) return null;
  return {
    status: r.status,
    operation: r.operation,
    result: r.result,
    errorCode: r.error_code,
    answeredAt: r.answered_at ? new Date(r.answered_at).toISOString() : null,
  };
}

// ── Agent side (§10.2 steps 1 and 5) ──────────────────────────────────────

/**
 * Resolve a request id to the physician who asked, through the tier1 job that
 * was sent to THIS device. Acting as that physician (the request is theirs)
 * keeps every tier2 access under the normal own-row RLS, and audited.
 */
async function requesterFor(device: AuthenticatedDevice, requestId: string): Promise<PracticeContext | null> {
  const [job] = await db1
    .select({ requestedBy: agentJob.requestedBy, role: members.role })
    .from(agentJob)
    .innerJoin(members, eq(members.id, agentJob.requestedBy))
    .where(
      and(
        eq(agentJob.deviceId, device.deviceId),
        eq(agentJob.practiceId, device.practiceId),
        eq(agentJob.kind, "cnas_call"),
        sql`${agentJob.payload}->>'requestId' = ${requestId}`,
      ),
    )
    .limit(1);
  if (!job?.requestedBy || job.role !== "physician") return null;
  if (!(await activeDevice(device.deviceId, device.practiceId))) return null;
  return {
    practiceId: device.practiceId,
    memberId: job.requestedBy,
    isAdmin: false,
    clinicalRole: "physician",
  };
}

export type AgentCnasRequest = {
  requestId: string;
  environment: CnasEnvironment;
  service: CnasService;
  url: string;
  ocspUrl: string;
  username: string;
  thumbprint: string;
  envelope: string;
  timeoutMs: number;
};

export async function fetchRequestForDevice(
  device: AuthenticatedDevice,
  requestId: string,
): Promise<AgentCnasRequest | null> {
  const ctx = await requesterFor(device, requestId);
  if (!ctx) return null;
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "cnas_submission.read", resourceTable: "tier2.cnas_submission", resourceId: requestId },
    async (tx) =>
      (await tx.execute(sql`
        update tier2.cnas_submission
           set status = 'fetched', fetched_at = now()
         where id = ${requestId} and device_id = ${device.deviceId}
           and status = 'pending' and expires_at > now()
        returning environment, operation, service_url, ocsp_url, cnas_username,
                  request_envelope, credential_id
      `)) as unknown as {
        environment: CnasEnvironment;
        operation: Operation;
        service_url: string;
        ocsp_url: string;
        cnas_username: string;
        request_envelope: string;
        credential_id: string;
      }[],
  );
  const r = rows[0];
  if (!r) return null;
  const [cred] = await db1
    .select({ thumbprint: signingCredential.thumbprintSha256 })
    .from(signingCredential)
    .where(and(eq(signingCredential.id, r.credential_id), eq(signingCredential.practiceId, device.practiceId)))
    .limit(1);
  if (!cred?.thumbprint) return null;
  return {
    requestId,
    environment: r.environment,
    service: SERVICE[r.operation],
    url: r.service_url,
    ocspUrl: r.ocsp_url,
    username: r.cnas_username,
    thumbprint: cred.thumbprint,
    envelope: r.request_envelope,
    // Long enough for the first PIN entry of the day during the handshake.
    timeoutMs: 90_000,
  };
}

export type AgentCnasResponse =
  | { httpStatus: number; contentType?: string; body: string; durationMs?: number; tokenRefreshed?: boolean }
  | { transportError: { code: string; message?: string }; durationMs?: number };

/** HTTP status → a code the UI explains (docs/cnas-pias-integration.md §1.4). */
function httpErrorCode(status: number): string {
  if (status === 401) return "cnas_unauthorized";
  if (status === 403) return "cnas_forbidden";
  return `http_${status}`;
}

export async function recordResponseForDevice(
  device: AuthenticatedDevice,
  requestId: string,
  response: AgentCnasResponse,
): Promise<boolean> {
  const ctx = await requesterFor(device, requestId);
  if (!ctx) return false;
  return applyCnasResponse(ctx, requestId, response, device.deviceId);
}

/**
 * Store and parse one CNAS response for a fetched request. `deviceId`, when
 * given, must match the request (the agent path); the simulator omits it.
 */
async function applyCnasResponse(
  ctx: PracticeContext,
  requestId: string,
  response: AgentCnasResponse,
  deviceId?: string,
): Promise<boolean> {
  return runWithAuditedPracticeContext(
    ctx,
    { action: "cnas_submission.write", resourceTable: "tier2.cnas_submission", resourceId: requestId },
    async (tx) => {
      const [row] = (await tx.execute(sql`
        select operation, request_envelope, request_meta from tier2.cnas_submission
         where id = ${requestId} and status = 'fetched'
           and (${deviceId ?? null}::uuid is null or device_id = ${deviceId ?? null}::uuid)
      `)) as unknown as { operation: Operation; request_envelope: string; request_meta: Record<string, string> }[];
      if (!row) return false;

      let status: "answered" | "failed" = "failed";
      let result: unknown = null;
      let errorCode: string | null = null;

      if ("transportError" in response) {
        errorCode = `transport_${response.transportError.code}`.slice(0, 40);
      } else if (response.httpStatus !== 200 && response.httpStatus !== 500) {
        // Axis returns SOAP faults with HTTP 500; anything else is transport.
        errorCode = httpErrorCode(response.httpStatus);
      } else if (row.operation === "getInsured") {
        const parsed = parseGetInsuredResponse(response.body);
        result = parsed;
        if (parsed.ok) status = "answered";
        else errorCode = parsed.error === "fault" ? "cnas_fault" : "cnas_malformed";
      } else {
        const cnp = /<pid[^>]*>(\d{13})<\/pid>/.exec(row.request_envelope)?.[1] ?? "";
        const parsed = parseGetReferralResponse(response.body, {
          serial: row.request_meta.serial ?? "",
          number: row.request_meta.number ?? "",
          stencil: row.request_meta.stencil ?? "",
          cnp,
        });
        result = parsed;
        if (parsed.ok) status = "answered";
        else errorCode = parsed.error === "fault" ? "cnas_fault" : "cnas_malformed";
      }

      const body = "body" in response ? response.body.slice(0, 3_000_000) : null;
      await tx.execute(sql`
        update tier2.cnas_submission
           set status = ${status},
               http_status = ${"httpStatus" in response ? response.httpStatus : null},
               response_body = ${body},
               transport_error = ${"transportError" in response ? JSON.stringify(response.transportError) : null}::jsonb,
               result = ${result === null ? null : JSON.stringify(result)}::jsonb,
               error_code = ${errorCode},
               duration_ms = ${response.durationMs ?? null},
               answered_at = now()
         where id = ${requestId}
      `);
      return true;
    },
  );
}
