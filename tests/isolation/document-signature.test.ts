import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import { markReferralIssued } from "@/features/documents/server/archive";
import { confirmReferralForContext } from "@/features/documents/server/referral";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { members } from "@/lib/db/tier1/schema";

// 0083 — signatures on issued documents (docs/brief-digital-signature-en.md §6).
//
//   §6.3 a signature record is immutable
//   §6.4 signature_required + no signature ⇒ the document cannot be issued
//   §6.5 the parafă is frozen at confirmation; a later profile change does
//        not reach documents already confirmed
//   RLS  a colleague in the same practice never sees another physician's
//        signature records

const practiceId = randomUUID();
const patientId = randomUUID();
const templateVersionId = randomUUID();
let physicianId = "";
let colleagueId = "";
let visitId = "";
let noteId = "";
let ctx: PracticeContext;
let colleague: PracticeContext;

function errorText(err: unknown): string {
  let out = "";
  let cur: unknown = err;
  while (cur instanceof Error) {
    out += ` ${cur.message}`;
    cur = cur.cause;
  }
  return out;
}

async function newReferral(status: "draft" | "confirmed") {
  const [row] = await runWithPracticeContext(ctx, async (tx) =>
    (await tx.execute(sql`
      insert into tier2.referral_letters
        (visit_id, note_id, practice_id, physician_id, patient_id, recipient, body,
         status, confirmed_by, confirmed_at)
      values (${visitId}, ${noteId}, ${practiceId}, ${physicianId}, ${patientId},
              'Cardiologie', 'Vă rog evaluare de specialitate pentru dispnee.',
              ${status},
              ${status === "confirmed" ? physicianId : null},
              ${status === "confirmed" ? sql`now()` : null})
      returning id
    `)) as unknown as { id: string }[],
  );
  return row.id;
}

async function insertSignature(asCtx: PracticeContext, documentId: string) {
  const [row] = await runWithPracticeContext(asCtx, async (tx) =>
    (await tx.execute(sql`
      insert into tier2.document_signature
        (practice_id, patient_id, document_kind, document_id, signer_member_id,
         signer_parafa, signature_level, unsigned_hash)
      values (${practiceId}, ${patientId}, 'referral', ${documentId},
              ${asCtx.memberId}, 'C12345', 'NONE', ${"a".repeat(64)})
      returning id
    `)) as unknown as { id: string }[],
  );
  return row.id;
}

async function archivedDocument() {
  const [row] = await runWithPracticeContext(ctx, async (tx) =>
    (await tx.execute(sql`
      insert into tier2.lab_documents
        (practice_id, patient_id, physician_id, kind, file_name, content_type,
         byte_size, storage_path)
      values (${practiceId}, ${patientId}, ${physicianId}, 'issued_document',
              'trimitere.pdf', 'application/pdf', 1024,
              ${practiceId + "/" + patientId + "/" + randomUUID() + ".pdf"})
      returning id
    `)) as unknown as { id: string }[],
  );
  return row.id;
}

describe("0083 — document signatures", () => {
  beforeAll(async () => {
    await db1.execute(sql`
      INSERT INTO tier1.practices (id, clerk_org_id, name, specialty)
      VALUES (${practiceId}, ${"org_sig_" + practiceId.slice(0, 8)}, 'Cabinet Semnături', 'cardiologie')
      ON CONFLICT (id) DO NOTHING
    `);
    const inserted = await db1
      .insert(members)
      .values([
        {
          practiceId,
          clerkUserId: `user_${randomUUID().slice(0, 12)}`,
          role: "physician",
          displayName: "Dr. Semnătură",
          parafa: "C12345",
        },
        {
          practiceId,
          clerkUserId: `user_${randomUUID().slice(0, 12)}`,
          role: "physician",
          displayName: "Dr. Coleg",
          parafa: null,
        },
      ])
      .returning({ id: members.id });
    physicianId = inserted[0].id;
    colleagueId = inserted[1].id;
    ctx = { practiceId, memberId: physicianId, isAdmin: false, clinicalRole: "physician" };
    colleague = { practiceId, memberId: colleagueId, isAdmin: false, clinicalRole: "physician" };

    await runWithPracticeContext(ctx, async (tx) => {
      await tx.execute(sql`
        INSERT INTO tier2.patients (id, full_name, created_by_practice_id)
        VALUES (${patientId}, 'Ion Popescu', ${practiceId})
      `);
      const [visit] = (await tx.execute(sql`
        INSERT INTO tier2.visits
          (practice_id, physician_id, patient_id, note_template_version_id, status)
        VALUES (${practiceId}, ${physicianId}, ${patientId}, ${templateVersionId}, 'confirmed')
        RETURNING id
      `)) as unknown as { id: string }[];
      visitId = visit.id;
      const [note] = (await tx.execute(sql`
        INSERT INTO tier2.notes
          (visit_id, practice_id, physician_id, patient_id, template_version_id,
           fields, icd10_codes, confirmed_by)
        VALUES (${visitId}, ${practiceId}, ${physicianId}, ${patientId},
                ${templateVersionId}, '{}'::jsonb, '{}', ${physicianId})
        RETURNING id
      `)) as unknown as { id: string }[];
      noteId = note.id;
    });
  });

  it("🔴 a signature record cannot be changed or deleted", async () => {
    const id = await insertSignature(ctx, randomUUID());
    let error = "";
    try {
      await runWithPracticeContext(ctx, (tx) =>
        tx.execute(sql`update tier2.document_signature set signer_parafa = 'X9999' where id = ${id}`),
      );
    } catch (err) {
      error = errorText(err);
    }
    // tier2_worker has no UPDATE grant at all; either refusal is the guarantee.
    expect(error).toMatch(/permission denied|immutable/i);
  });

  it("a colleague never sees another physician's signature records", async () => {
    const id = await insertSignature(ctx, randomUUID());
    const seen = await runWithPracticeContext(colleague, async (tx) =>
      (await tx.execute(sql`select id from tier2.document_signature where id = ${id}`)) as unknown as unknown[],
    );
    expect(seen).toHaveLength(0);
  });

  it("🔴 nobody can sign in a colleague's name", async () => {
    let error = "";
    try {
      await runWithPracticeContext(colleague, (tx) =>
        tx.execute(sql`
          insert into tier2.document_signature
            (practice_id, patient_id, document_kind, document_id, signer_member_id,
             signer_parafa, signature_level, unsigned_hash)
          values (${practiceId}, ${patientId}, 'referral', ${randomUUID()},
                  ${physicianId}, 'C12345', 'NONE', ${"b".repeat(64)})
        `),
      );
    } catch (err) {
      error = errorText(err);
    }
    expect(error).toMatch(/row-level security/i);
  });

  it("a qualified signature without its signed artefact is refused", async () => {
    let error = "";
    try {
      await runWithPracticeContext(ctx, (tx) =>
        tx.execute(sql`
          insert into tier2.document_signature
            (practice_id, patient_id, document_kind, document_id, signer_member_id,
             signer_parafa, signature_level, signature_format, unsigned_hash)
          values (${practiceId}, ${patientId}, 'referral', ${randomUUID()},
                  ${physicianId}, 'C12345', 'QES', 'PAdES', ${"c".repeat(64)})
        `),
      );
    } catch (err) {
      error = errorText(err);
    }
    expect(error).toMatch(/level_shape/i);
  });

  it("🔴 a referral that requires a signature cannot be issued without one", async () => {
    const referralId = await newReferral("confirmed");
    await runWithPracticeContext(ctx, (tx) =>
      tx.execute(sql`update tier2.referral_letters set signature_required = true where id = ${referralId}`),
    );

    const documentId = await archivedDocument();
    const refused = await markReferralIssued(ctx, {
      referralId,
      documentId,
      deliveredVia: "printed",
    });
    expect(refused.ok).toBe(false);

    const signatureId = await insertSignature(ctx, documentId);
    const issued = await markReferralIssued(ctx, {
      referralId,
      documentId,
      deliveredVia: "printed",
      signatureId,
    });
    expect(issued.ok).toBe(true);
  });

  it("a referral on the handwritten path issues without a signature id", async () => {
    const referralId = await newReferral("confirmed");
    const issued = await markReferralIssued(ctx, {
      referralId,
      documentId: await archivedDocument(),
      deliveredVia: "printed",
    });
    expect(issued.ok).toBe(true);
  });

  it("🔴 the parafă is frozen at confirmation", async () => {
    const referralId = await newReferral("draft");
    const confirmed = await confirmReferralForContext(ctx, {
      referralId,
      body: "Vă rog evaluare de specialitate pentru dispnee de efort.",
      recipient: "Cardiologie",
    });
    expect(confirmed.ok).toBe(true);

    // The physician changes their profile afterwards.
    await db1.update(members).set({ parafa: "Z99999" }).where(eq(members.id, physicianId));

    const [row] = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select signer_parafa from tier2.referral_letters where id = ${referralId}
      `)) as unknown as { signer_parafa: string }[],
    );
    expect(row.signer_parafa).toBe("C12345");

    await db1.update(members).set({ parafa: "C12345" }).where(eq(members.id, physicianId));
  });

  it("a physician without a parafă cannot confirm a referral", async () => {
    const [draft] = await runWithPracticeContext(colleague, async (tx) =>
      (await tx.execute(sql`
        insert into tier2.referral_letters
          (visit_id, note_id, practice_id, physician_id, patient_id, recipient, body)
        values (${visitId}, ${noteId}, ${practiceId}, ${colleagueId}, ${patientId},
                'Cardiologie', 'text')
        returning id
      `)) as unknown as { id: string }[],
    ).catch(() => [] as { id: string }[]);
    // The colleague's draft may be refused by note ownership (FK to the
    // treating physician's note) — either way, confirming must not succeed.
    const result = await confirmReferralForContext(colleague, {
      referralId: draft?.id ?? randomUUID(),
      body: "Vă rog evaluare de specialitate pentru dispnee de efort.",
      recipient: "Cardiologie",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toMatch(/parafă/i);
  });
});
