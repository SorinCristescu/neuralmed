import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import postgres from "postgres";
import { describe, expect, it } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { writeNoteFields } from "@/features/scribe/server/note-fields";
import { db1 } from "@/lib/db/tier1/client";
import {
  formTemplates,
  formTemplateVersions,
  practices,
} from "@/lib/db/tier1/schema";
import {
  reviewFieldForContext,
  reviewIcd10ForContext,
  reviewMedicationLineForContext,
} from "@/features/scribe/server/review";
import { confirmNoteForContext } from "@/features/scribe/server/confirm";

// TASK-045 — 🎯 MAGIC MOMENT VERIFICATION (CI-green, fixture-mocked STT).
//
// The magic moment is: a recorded consultation becomes a review-ready draft,
// the physician reviews it by keyboard (confirm a field, commit ICD-10 codes
// from the nomenclature, confirm medication lines PER LINE), and one keystroke
// turns it into an immutable, audited clinical note. This test drives that
// WHOLE journey through the REAL server functions — starting from the draft
// the pipeline produces from the STT-stub transcript (extraction itself is a
// live-Sonnet step, cred-gated, so we seed its deterministic output) — and
// asserts the record the founder demos: an immutable note, per-line
// prescriptions, nomenclature-validated diagnoses, the FR-014 edit distance,
// and the audit trail.
//
// The browser walkthrough (Playwright) that clicks this same flow in the UI is
// documented in docs/demo-script.md and is run manually pending Clerk
// test-instance credentials + CI secrets (same "authed click-through pending
// founder" caveat as TASK-030/034).

const SCHEMA = {
  title: "Notă consultație cardiologie",
  locale: "ro",
  fields: [
    { key: "motiv", label: "Motivul prezentării", type: "text", required: true },
    {
      key: "diagnostic",
      label: "Diagnostic",
      type: "text",
      required: true,
      safetyType: "icd10",
    },
    {
      key: "tratament",
      label: "Tratament",
      type: "textarea",
      required: false,
      safetyType: "medication",
    },
  ],
};

// The draft as extraction leaves it: everything PENDING, the diagnosis a
// free-text AI guess (not yet a code), three medication lines unreviewed.
const RAW_DRAFT = {
  motiv: {
    value: "palpitații și oboseală la efort de circa două săptămâni",
    confidence: 0.9,
    evidence: "se prezintă pentru palpitații și oboseală la efort",
    status: "pending",
  },
  diagnostic: {
    value: "fibrilație atrială",
    confidence: 0.8,
    evidence: "sugestiv de fibrilație atrială",
    status: "pending",
  },
  tratament: {
    value: [
      { drug: "Metoprolol", dose: "50 mg", frequency: "2x/zi", duration: null },
      { drug: "Apixaban", dose: "5 mg", frequency: "2x/zi", duration: null },
      { drug: "Aspenter", dose: "75 mg", frequency: "1x/zi", duration: null },
    ],
    confidence: 0.85,
    evidence: null,
    status: "pending",
    lineStatuses: ["pending", "pending", "pending"],
  },
};

// The STT-stub transcript the pipeline would have produced (see
// src/lib/stt/dispatch.ts STUB_TRANSCRIPT) — stored so the note has a real
// provenance chain behind it.
const STUB_TRANSCRIPT =
  "Pacientul se prezintă pentru palpitații și oboseală la efort. La examen: " +
  "ritm neregulat, sugestiv de fibrilație atrială. Continuăm metoprolol 50 mg " +
  "de două ori pe zi și începem apixaban 5 mg de două ori pe zi.";

// Hand the connection string to postgres() whole — the hand-parse this
// replaces passed a percent-encoded password through as a literal and failed
// auth every time. See tests/isolation/tier2-core.test.ts for the full note.
function adminClient() {
  const url = process.env.DATABASE_URL_ADMIN;
  if (!url) throw new Error("DATABASE_URL_ADMIN is not set");
  return postgres(url, { prepare: false, max: 1 });
}

// No afterAll cleanup: notes are immutable via the 0013 trigger (undeletable
// even by admin) and they FK to visits, so the row graph is intentionally
// permanent. Each run seeds a fresh unique practice — the same accumulate-in-
// the-test-DB pattern the confirm/review isolation tests use.

describe("🎯 magic moment — transcript → keyboard review → immutable note", () => {
  it("drives the full journey and lands an immutable, audited note", async () => {
    // ── Onboard: a practice with its clinical-note schema ──────────────────
    const [practice] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_magic_${randomUUID().slice(0, 12)}`,
        name: "Cabinet Magic Moment",
        specialty: "cardiologie",
      })
      .returning({ id: practices.id });
    const practiceId = practice.id;

    const [template] = await db1
      .insert(formTemplates)
      .values({
        practiceId,
        kind: "clinical_note",
        name: "Notă consultație cardiologie",
        status: "active",
        currentVersion: 1,
      })
      .returning({ id: formTemplates.id });
    const [version] = await db1
      .insert(formTemplateVersions)
      .values({ templateId: template.id, version: 1, schema: SCHEMA })
      .returning({ id: formTemplateVersions.id });

    const physicianId = randomUUID();
    const patientId = randomUUID();
    const ctx: PracticeContext = {
      practiceId,
      memberId: physicianId,
      isAdmin: false,
      clinicalRole: "physician",
      clerkUserId: "user_magic_moment",
    };

    // ── Pipeline output: visit at draft_ready with the STT-stub transcript
    //    and the extracted (pending) draft. ────────────────────────────────
    const visitId = await runWithPracticeContext(ctx, async (tx) => {
      await tx.execute(sql`
        insert into tier2.patients (id, full_name, created_by_practice_id)
        values (${patientId}, 'Ion Popescu', ${practiceId})
      `);
      const rows = (await tx.execute(sql`
        insert into tier2.visits
          (practice_id, physician_id, patient_id, note_template_version_id, status)
        values (${practiceId}, ${physicianId}, ${patientId}, ${version.id}, 'draft_ready')
        returning id
      `)) as unknown as { id: string }[];
      const visit = rows[0].id;
      await tx.execute(sql`
        insert into tier2.transcripts
          (visit_id, practice_id, physician_id, raw_text, redacted_text, stt_meta)
        values (${visit}, ${practiceId}, ${physicianId}, ${STUB_TRANSCRIPT},
                ${STUB_TRANSCRIPT}, ${JSON.stringify({ provider: "stub" })}::jsonb)
      `);
      await tx.execute(sql`
        insert into tier2.note_drafts (visit_id, practice_id, physician_id)
        values (${visit}, ${practiceId}, ${physicianId})
      `);
      // W4-c: field VALUES live in tier2.visit_note_field. Seeding through the
      // repository is what the pipeline does, so the fixture exercises the
      // real write path rather than a storage shape nothing reads any more.
      await writeNoteFields(tx, {
        visitId: visit,
        practiceId,
        physicianId,
        schema: SCHEMA as never,
        fields: RAW_DRAFT as never,
      });
      return visit;
    });

    // ── Keyboard review, through the real server actions ───────────────────
    // 1. Confirm the reason for the visit.
    const motiv = await reviewFieldForContext(ctx, {
      visitId,
      fieldKey: "motiv",
      action: { kind: "confirm" },
    });
    expect(motiv.ok).toBe(true);

    // 2. Commit the diagnosis as a real nomenclature code (FR-013). A manual
    //    diagnosis only enters the record via an ICD-10 code validated against
    //    tier1.icd10_codes, so we pick a genuine one.
    const [code] = (await db1.execute(sql`
      select code, label_ro from tier1.icd10_codes limit 1
    `)) as unknown as { code: string; label_ro: string }[];
    expect(code?.code).toBeTruthy();
    const diagnostic = await reviewIcd10ForContext(ctx, {
      visitId,
      fieldKey: "diagnostic",
      codes: [code.code],
    });
    expect(diagnostic.ok).toBe(true);

    // 3. Confirm medications PER LINE (FR-012): keep the first two, reject the
    //    third — no bulk action.
    for (const [lineIndex, kind] of [
      [0, "confirm"],
      [1, "confirm"],
      [2, "reject"],
    ] as const) {
      const line = await reviewMedicationLineForContext(ctx, {
        visitId,
        fieldKey: "tratament",
        lineIndex,
        action: { kind },
      });
      expect(line.ok).toBe(true);
    }

    // ── The keystroke: confirm → immutable note ────────────────────────────
    const confirmed = await confirmNoteForContext(ctx, { visitId });
    expect(confirmed.ok).toBe(true);
    if (!confirmed.ok) return;
    const noteId = confirmed.noteId;

    // ── The record the founder demos ───────────────────────────────────────
    await runWithPracticeContext(ctx, async (tx) => {
      const [note] = (await tx.execute(sql`
        select id, fields, icd10_codes, confirmed_by, confirmed_at
        from tier2.notes where visit_id = ${visitId}
      `)) as unknown as {
        id: string;
        fields: Record<string, unknown>;
        icd10_codes: string[];
        confirmed_by: string;
        confirmed_at: string;
      }[];
      expect(note.id).toBe(noteId);
      expect(note.confirmed_by).toBe(physicianId);
      expect(note.confirmed_at).toBeTruthy();
      expect(note.fields.motiv).toBe(RAW_DRAFT.motiv.value);
      // The diagnosis is the committed code, not the free-text AI guess.
      expect(note.icd10_codes).toEqual([code.code]);
      // Two confirmed medication lines; the rejected third is gone.
      expect((note.fields.tratament as unknown[]).length).toBe(2);

      // Per-line prescriptions carry the two confirmed drugs (W5: rows).
      const rxLines = (await tx.execute(sql`
        select pl.commercial_name
        from tier2.prescriptions p
        join tier2.prescription_line pl on pl.prescription_id = p.id
        where p.note_id = ${noteId}
        order by pl.line_no
      `)) as unknown as { commercial_name: string }[];
      expect(rxLines.map((l) => l.commercial_name)).toEqual([
        "Metoprolol",
        "Apixaban",
      ]);

      // FR-014 edit distance is stored, and the visit is confirmed.
      const [state] = (await tx.execute(sql`
        select v.status, d.edit_distance
        from tier2.visits v
        join tier2.note_drafts d on d.visit_id = v.id
        where v.id = ${visitId}
      `)) as unknown as {
        status: string;
        edit_distance: { aggregate: { distance: number } };
      }[];
      expect(state.status).toBe("confirmed");
      expect(state.edit_distance?.aggregate).toBeTruthy();
    });

    // ── Immutable: the signed note cannot be altered ───────────────────────
    await expect(
      runWithPracticeContext(ctx, (tx) =>
        tx.execute(sql`
          update tier2.notes set fields = '{}'::jsonb where visit_id = ${visitId}
        `),
      ),
    ).rejects.toThrow();

    // ── Audit trail: the confirm wrote an immutable access-log row for the
    //    note, attributed to the physician. ─────────────────────────────────
    const admin = adminClient();
    try {
      const rows = await admin`
        select action, resource_table, actor_clerk_id
        from audit.access_log
        where practice_id = ${practiceId}::uuid
          and resource_table = 'tier2.notes'
      `;
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => r.actor_clerk_id === "user_magic_moment")).toBe(true);
    } finally {
      await admin.end();
    }
  }, 30_000);
});
