import "server-only";

import { createElement } from "react";

import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";

import {
  DOCUMENT_CATALOGUE,
  documentEntry,
  type DocumentKind,
} from "@/features/documents/catalogue";
import { renderForVisit, type IssueFailure } from "@/features/documents/server/issue";
import { documentFormKinds } from "@/features/documents/server/form-documents";
import { signAndArchive } from "@/features/documents/server/sign-step";
import { resolveDocumentTemplate } from "@/features/documents/server/templates";
import { IssuedDocumentPdf } from "@/lib/pdf/issued-document";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";
import { eq } from "drizzle-orm";

// The issue-from-visit flow (W7 UI, plan phase B).
//
// §5.4: "🔴 Physician reviews and confirms before issuing — the referral is a
// clinical artefact, not an automatic export." So this is TWO steps, not one:
//
//   previewDocumentForContext  → renders the template, returns editable prose
//   issueDocumentForContext    → takes the physician's FINAL text, freezes it
//
// ⚠️ THE SECOND STEP TAKES THE BODY FROM THE CLIENT, ON PURPOSE, AND THAT IS
// SAFE ONLY BECAUSE OF WHAT IT DOES NOT TRUST. The physician's edits are the
// point of the flow — a referral that needs one extra sentence must not
// require a template change. But the confirmed-content gate is re-run at issue
// time regardless (renderForVisit → buildVisitContext → refuses a visit with
// no signed note), so a client cannot use the body parameter to issue a
// document for an UNCONFIRMED visit. The prose is the physician's; the
// permission is not.

export type DocumentOption = {
  kind: DocumentKind;
  name: string;
  /** false ⇒ available; true ⇒ statutory and deferred, with a reason. */
  unavailable: boolean;
  reason: string | null;
  /**
   * "form" ⇒ the practice has a published document form for this kind (0080)
   * and the physician fills it; "text" ⇒ the legacy {{placeholder}} body.
   */
  mode: "form" | "text";
};

/**
 * Which documents this practice can issue, and why the others cannot.
 *
 * 🔴 The five statutory CNAS forms are returned WITH their reason rather than
 * omitted. A physician who cannot find "certificat de concediu medical" will
 * assume the platform is broken; one who reads "macheta nu este publicată
 * pentru noul PIAS" knows it is a real external constraint, not a bug.
 */
export async function listDocumentOptionsForContext(
  ctx: PracticeContext,
): Promise<DocumentOption[]> {
  const options: DocumentOption[] = [];
  // A published document form wins over the legacy text body — and makes a
  // kind issuable even where no text body exists.
  const formKinds = await documentFormKinds(ctx.practiceId);
  for (const entry of DOCUMENT_CATALOGUE) {
    if (formKinds.has(entry.kind)) {
      options.push({
        kind: entry.kind,
        name: entry.name,
        unavailable: false,
        reason: null,
        mode: "form",
      });
      continue;
    }
    if (entry.body === null) {
      options.push({
        kind: entry.kind,
        name: entry.name,
        unavailable: true,
        reason: entry.deferredReason ?? "Fără machetă publicată.",
        mode: "text",
      });
      continue;
    }
    const template = await resolveDocumentTemplate(ctx.practiceId, entry.kind);
    options.push({
      kind: entry.kind,
      name: entry.name,
      unavailable: template === null,
      reason: template === null ? "Șablonul nu este configurat." : null,
      mode: "text",
    });
  }
  return options;
}

export type PreviewResult =
  | { ok: true; body: string; templateId: string; patientId: string }
  | { ok: false; error: IssueFailure };

/** Step one: render the template over the visit's CONFIRMED content. */
export async function previewDocumentForContext(
  ctx: PracticeContext,
  input: { visitId: string; kind: DocumentKind; question?: string | null },
): Promise<PreviewResult> {
  const template = await resolveDocumentTemplate(ctx.practiceId, input.kind);
  if (!template) {
    const entry = documentEntry(input.kind);
    return {
      ok: false,
      error: {
        code: "GONE",
        message:
          entry?.deferredReason ??
          "Nu există un șablon pentru acest tip de document.",
      },
    };
  }

  const identity = await practiceIdentity(ctx);
  const rendered = await renderForVisit(ctx, {
    visitId: input.visitId,
    template,
    extra: {
      ...identity,
      // The physician's own question/recommendation, typed before preview.
      // Several bodies reference it and `required_fields` may demand it.
      "referral.question": input.question?.trim() || undefined,
      "issued.date": new Date().toISOString().slice(0, 10),
    },
  });
  if (!rendered.ok) return { ok: false, error: rendered.error };

  return {
    ok: true,
    body: rendered.body,
    templateId: template.id,
    patientId: rendered.context.patientId,
  };
}

export type IssueResult =
  | { ok: true; documentId: string }
  | { ok: false; error: IssueFailure };

/**
 * Step two: freeze the physician's final text as a PDF and archive it.
 *
 * The confirmed-content gate re-runs here — see the header. `previewDocument`
 * having succeeded earlier is not carried forward as permission.
 */
export async function issueDocumentForContext(
  ctx: PracticeContext,
  input: { visitId: string; kind: DocumentKind; body: string },
): Promise<IssueResult> {
  const entry = documentEntry(input.kind);
  if (!entry || entry.body === null) {
    return {
      ok: false,
      error: { code: "STATUTORY", message: "Acest document nu poate fi emis încă." },
    };
  }

  // ⚠️ Re-derive the visit context rather than trusting the preview round.
  // A caller could otherwise post a body for a visit that has since been
  // amended, or was never confirmed at all.
  const template = await resolveDocumentTemplate(ctx.practiceId, input.kind);
  if (!template) {
    return {
      ok: false,
      error: { code: "GONE", message: "Șablonul nu mai există." },
    };
  }
  const identity = await practiceIdentity(ctx);
  const gate = await renderForVisit(ctx, {
    visitId: input.visitId,
    template,
    extra: { ...identity, "issued.date": new Date().toISOString().slice(0, 10) },
  });
  if (!gate.ok) return { ok: false, error: gate.error };

  const issuedAt = new Date().toISOString();
  const pdf = await renderToBuffer(
    createElement(IssuedDocumentPdf, {
      data: {
        title: entry.name,
        // The PHYSICIAN'S text, not the template's — that is the whole point
        // of the edit step.
        body: input.body,
        practiceName: identity["practice.name"] ?? "Cabinet medical",
        practiceAddress: identity["practice.address"] ?? "",
        physicianName: identity["physician.full_name"] ?? "Medic",
        physicianSpecialty: identity["physician.specialty"] ?? "",
        parafa: identity["physician.parafa"] ?? "",
        // From the audited tier2 read, not from `identity` (tier1, no PHI).
        patientName: gate.context.patientName,
        issuedAt,
      },
    }) as React.ReactElement<DocumentProps>,
  );

  const archived = await signAndArchive(ctx, {
    documentKind: "issued_document",
    patientId: gate.context.patientId,
    visitId: input.visitId,
    title: `${entry.name} — ${issuedAt.slice(0, 10)}`,
    bytes: new Uint8Array(pdf),
    parafa: identity["physician.parafa"],
  });
  if (!archived.ok) {
    return { ok: false, error: { code: "GONE", message: archived.error.message } };
  }
  return { ok: true, documentId: archived.document.documentId };
}

/**
 * Practice and physician identity for the placeholders.
 *
 * tier1 only — names and codes, never PHI. The patient's own name is merged in
 * by the caller from tier2 where it belongs.
 */
async function practiceIdentity(
  ctx: PracticeContext,
): Promise<Record<string, string | undefined>> {
  const [row] = await db1
    .select({
      practiceName: practices.name,
      // The postal address is three columns (0026), not one.
      addressLine: practices.addressLine,
      city: practices.city,
      physicianName: members.displayName,
      physicianSpecialty: members.specialty,
      parafa: members.parafa,
    })
    .from(members)
    .innerJoin(practices, eq(practices.id, members.practiceId))
    .where(eq(members.id, ctx.memberId))
    .limit(1);

  const address = [row?.addressLine, row?.city].filter(Boolean).join(", ");
  return {
    "practice.name": row?.practiceName ?? undefined,
    "practice.address": address || undefined,
    "physician.full_name": row?.physicianName ?? undefined,
    "physician.specialty": row?.physicianSpecialty ?? undefined,
    // 0072. Left undefined when unset so renderDocument REFUSES the template
    // rather than issuing a document with a blank parafa — the code identifies
    // who takes responsibility for the referral, and absent is not the same as
    // pending.
    "physician.parafa": row?.parafa ?? undefined,
  };
}
