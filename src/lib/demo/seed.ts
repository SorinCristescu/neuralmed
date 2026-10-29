import "server-only";

import { DEMO_FILES_PREFIX, DEMO_SEED_VERSION, demoStaticFiles } from "@/lib/demo/files";

export { DEMO_FILES_PREFIX, DEMO_SEED_VERSION, demoStaticFiles };

import { randomUUID } from "node:crypto";

import { inArray, sql } from "drizzle-orm";

import { formatInvoiceNumber } from "@/features/billing/server/invoices";
import { assignForAppointment } from "@/features/onboarding/server/assign";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPatientContext, runWithPracticeContext, type Tier2Tx } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { icd10Codes, specialty } from "@/lib/db/tier1/schema";
import {
  blueprintIcd10Codes,
  buildBlueprint,
  newCallerPhone,
  NOTE_STARTER,
  patientPhones,
  TEMPLATE_STARTERS,
  visitRef,
  type Blueprint,
  type DemoPhysicianKey,
} from "@/lib/demo/blueprint";
import { refKey } from "@/lib/demo/blueprint/calendar";
import { dateOf, instantOf } from "@/lib/demo/blueprint/dates";
import { DEMO_ICD10 } from "@/lib/demo/blueprint/icd10";
import { demoCnp, demoEmail, MAX_DEMO_SLOT } from "@/lib/demo/blueprint/identity";
import { insertRows, json, type Row } from "@/lib/demo/builders/bulk";
import { noteFieldRows } from "@/lib/demo/builders/notes";
import {
  agendaIdentityRows,
  clinicalRows,
  consentRows,
  documentedIdentityRows,
  emptyClinicalRows,
  emptyIdentityRows,
  scenarioIdentityRows,
  type Identity,
  type RecordContext,
} from "@/lib/demo/builders/record";
import { templateRows } from "@/lib/demo/builders/templates";
import { DEMO_PERSONAS, demoPatientClerkId, type DemoPersonaIds } from "@/lib/demo/personas";

// Demo blueprint seeder (docs/plans/cabinet-demo.md §Step 5).
//
// Contract used by src/lib/demo/cabinet.ts:
//   - the practice row and the four persona members already exist;
//   - seedDemoCabinet writes EVERYTHING else for one cabinet, with every
//     date computed from `today`, in well under 5 s;
//   - DEMO_SEED_VERSION is bumped whenever the blueprint changes, which
//     retires old cabinets and builds fresh ones on the next visit.
//
// The data is src/lib/demo/blueprint (pure, deterministic); this file only
// writes it, area by area, with multi-row inserts:
//   1. tier1: forms, visit types, working hours           (db1)
//   2. tier2: patients + identity rows                    (as the owner)
//   3. tier1: appointments, draft invoices                (db1)
//   4. tier2: each physician's clinical records, AS that physician — RLS
//      scopes notes, prescriptions, lab results and documents to the
//      physician on the row (owner and doctor run in parallel)
//   5. tier2: tasks, proposals, pre-visit answers, the
//      Posibil duplicat pairs and the forms of today's Pacient sosit (#19)
//   6. tier2: the Mesaje threads (#90), each side writing as itself
// tier2 never references tier1 by FK: ICD-10 labels and specialty codes are
// read with db1 first and carried in.

/** Storage prefix of the static demo files (lab reports, issued documents). */


type SeededAppointment = { id: string; startsAt: string; endsAt: string; patientRef: string; visitType: string };

export async function seedDemoCabinet(input: {
  practiceId: string;
  personas: DemoPersonaIds;
  today: Date;
}): Promise<void> {
  const { practiceId, personas } = input;
  const bp = buildBlueprint(input.today);
  const newId = () => randomUUID();

  const physicianId: Record<DemoPhysicianKey, string> = { owner: personas.owner, doctor: personas.doctor };
  const parafa = Object.fromEntries(
    DEMO_PERSONAS.filter((p) => p.key === "owner" || p.key === "doctor").map((p) => [p.key, p.parafa]),
  ) as Record<DemoPhysicianKey, string | null>;
  const ctxFor = (physician: DemoPhysicianKey): PracticeContext => ({
    practiceId,
    memberId: physicianId[physician],
    isAdmin: physician === "owner",
    clinicalRole: "physician",
  });

  // --- tier1 reference reads (ICD-10 labels, specialty codes, the slot) -----
  const [icdRows, specialtyRows, slot] = await Promise.all([
    db1
      .select({ code: icd10Codes.code, label: icd10Codes.labelRo })
      .from(icd10Codes)
      .where(inArray(icd10Codes.code, blueprintIcd10Codes(bp))),
    db1
      .select({ code: specialty.code })
      .from(specialty)
      .where(inArray(specialty.code, ["cardiologie", "medicina_familie", "diabet"])),
    demoSlot(practiceId),
  ]);
  const icd = new Map(icdRows.map((r) => [r.code, r.label]));
  const specialties = new Set(specialtyRows.map((r) => r.code));

  // --- 1. forms, visit types, working hours ---------------------------------
  const forms = templateRows({
    practiceId,
    starterKeys: TEMPLATE_STARTERS,
    publishedBy: personas.owner,
    publishedAt: new Date().toISOString(),
    newId,
  });
  const visitTypeId = Object.fromEntries(bp.visitTypes.map((v) => [v.key, newId()]));
  const step1 = db1.transaction(async (tx) => {
    await insertRows(tx, "tier1.form_templates", forms.templates);
    await insertRows(tx, "tier1.form_template_versions", forms.versions);
    await insertRows(tx, "tier1.template_lineage", forms.lineage);
    await insertRows(
      tx,
      "tier1.visit_types",
      bp.visitTypes.map((v) => ({
        id: visitTypeId[v.key],
        practice_id: practiceId,
        name: v.name,
        specialty: v.specialty,
        duration_min: v.durationMin,
        price_cents: v.priceCents,
        currency: "RON",
        note_template_id: forms.templateId[NOTE_STARTER[v.physician]],
        intake_template_id: forms.templateId.intake_generic,
        active: true,
      })),
    );
    await insertRows(
      tx,
      "tier1.member_availability",
      bp.availability.map((a) => ({
        id: newId(),
        practice_id: practiceId,
        member_id: physicianId[a.physician],
        weekday: a.weekday,
        start_time: a.start,
        end_time: a.end,
      })),
    );
  });

  const ctx: RecordContext = {
    practiceId,
    physicianId,
    parafa,
    instant: (at) => instantOf(bp.todayDate, at).toISOString(),
    date: (day) => dateOf(bp.todayDate, day),
    newId,
    icdLabel: (code) => icd.get(code) ?? DEMO_ICD10[code] ?? code,
    hasSpecialty: (code) => specialties.has(code),
    filePrefix: DEMO_FILES_PREFIX,
    noteTemplateVersionId: {
      owner: forms.versionId[NOTE_STARTER.owner],
      doctor: forms.versionId[NOTE_STARTER.doctor],
    },
  };

  // --- 2. patients, under a per-cabinet identity slot ------------------------
  const patientId = new Map<string, string>(); // profile key, or "a<index>"
  for (const p of bp.patients) patientId.set(p.key, newId());
  for (const a of bp.agenda) patientId.set(`a${a.index}`, newId());
  for (const s of bp.scenarios) patientId.set(s.key, newId());
  const [, identities] = await Promise.all([step1, writePatients(bp, ctx, patientId, slot, ctxFor("owner"), input.today)]);

  // --- 3. appointments + draft invoices -------------------------------------
  const appointment = new Map<string, SeededAppointment>();
  const appointmentRows: Row[] = bp.appointments.map((a) => {
    const id = newId();
    const startsAt = instantOf(bp.todayDate, a.at);
    const endsAt = new Date(startsAt.getTime() + a.durationMin * 60_000);
    const patientRef = patientId.get(refKey(a.patient))!;
    appointment.set(a.ref, {
      id,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      patientRef,
      visitType: a.visitType,
    });
    return {
      id,
      practice_id: practiceId,
      physician_id: physicianId[a.physician],
      visit_type_id: visitTypeId[a.visitType],
      patient_ref: patientRef,
      starts_at: startsAt.toISOString(),
      ends_at: endsAt.toISOString(),
      status: a.status,
      channel: a.channel,
    };
  });
  const year = Number(bp.todayDate.slice(0, 4));
  await db1.transaction(async (tx) => {
    await insertRows(tx, "tier1.appointments", appointmentRows);
    // The invoice cron does not run in the demo: a few drafts, as it would
    // have made them, for the most recent confirmed consultations.
    await insertRows(
      tx,
      "tier1.invoices",
      bp.invoices.map((inv, i) => {
        const appt = appointment.get(inv.appointmentRef)!;
        const vt = bp.visitTypes.find((v) => v.key === appt.visitType)!;
        return {
          id: newId(),
          practice_id: practiceId,
          appointment_id: appt.id,
          patient_ref: appt.patientRef,
          seq: i + 1,
          number: formatInvoiceNumber(i + 1, year),
          lines: json([{ code: "CONS", description: vt.name, qty: 1, unit_cents: vt.priceCents }]),
          total_cents: vt.priceCents,
          currency: "RON",
          status: "draft",
        };
      }),
    );
  });

  // --- 4. clinical records, each physician as themselves ---------------------
  const clinical = (["owner", "doctor"] as const).map((physician) =>
    runWithPracticeContext(ctxFor(physician), async (tx) => {
      const rows = emptyClinicalRows();
      for (const p of bp.patients.filter((x) => x.physician === physician)) {
        clinicalRows({
          ctx,
          patient: p,
          patientId: patientId.get(p.key)!,
          appointment: (i) => appointment.get(visitRef(p.key, i))!,
          out: rows,
        });
      }
      // FK order: visits first; the note before its prescription; the
      // history after the visits it points at.
      await insertRows(tx, "tier2.visits", rows.visits);
      await insertRows(tx, "tier2.visit_vitals", rows.vitals);
      await insertRows(tx, "tier2.visit_diagnosis", rows.diagnoses);
      await insertRows(tx, "tier2.notes", rows.notes);
      await insertRows(tx, "tier2.visit_note_field", rows.noteFields);
      await insertRows(tx, "tier2.prescriptions", rows.prescriptions);
      await insertRows(tx, "tier2.prescription_line", rows.prescriptionLines);
      await insertRows(tx, "tier2.visit_summaries", rows.summaries);
      await insertRows(tx, "tier2.patient_allergy", rows.allergies);
      await insertRows(tx, "tier2.patient_history_item", rows.history);
      await insertRows(tx, "tier2.patient_medication", rows.medication);
      await insertRows(tx, "tier2.patient_supplement", rows.supplements);
      await insertRows(tx, "tier2.lab_documents", rows.labDocuments);
      await insertRows(tx, "tier2.lab_results", rows.labResults);
      await insertRows(tx, "tier2.referral_letters", rows.referrals);
      await insertRows(tx, "tier2.medical_certificate", rows.certificates);
      await writeDrafts(tx, bp, ctx, physician, patientId, appointment);
    }),
  );

  // --- 5. messages, tasks, proposals, pre-visit answers ----------------------
  const activity = runWithPracticeContext(ctxFor("owner"), async (tx) => {
    await writeActivity(tx, bp, ctx, patientId, identities, appointment, forms.versionId.intake_generic, {
      callerPhone: newCallerPhone(bp, slot),
      personas,
    });
  });
  const directForms = writeDirectArrivalForms(bp, ctx, ctxFor("owner"), patientId, appointment, forms.templateId, input.today);

  await Promise.all([...clinical, activity, directForms]);

  // --- 6. Mesaje between the Pacienți and the Recepție ---------------------
  await writeMessages(bp, ctx, ctxFor("owner"), patientId, personas, input.today);
}

/**
 * The Mesaje threads (#90). Each side writes as itself, through the same RLS
 * the app uses: the Pacient from the portal (its Cont de pacient, linked by
 * binding the Fișă), the cabinet as the Recepție persona. Moments that fall
 * after `now` (a reset early in the morning) are pulled back before it, in
 * order, so no Mesaj comes from the future.
 */
async function writeMessages(
  bp: Blueprint,
  ctx: RecordContext,
  ownerCtx: PracticeContext,
  patientId: Map<string, string>,
  personas: DemoPersonaIds,
  now: Date,
): Promise<void> {
  if (bp.messages.length === 0) return;
  const reception = DEMO_PERSONAS.find((p) => p.key === "reception")!;
  const receptionCtx: PracticeContext = {
    practiceId: ctx.practiceId,
    memberId: personas.reception,
    isAdmin: reception.isAdmin,
    clinicalRole: "receptionist",
  };

  type Planned = { id: string; pid: string; account: string; from: "patient" | "practice"; body: string; at: number; read: boolean };
  const planned: Planned[] = bp.messages.flatMap((t) =>
    t.messages.map((m) => ({
      id: ctx.newId(),
      pid: patientId.get(t.patientKey)!,
      account: demoPatientClerkId(ctx.practiceId, t.patientKey),
      from: m.from,
      body: m.body,
      at: new Date(ctx.instant(m.at)).getTime(),
      read: m.read,
    })),
  );
  // Clamp to now, keeping the order: the k-th latest Mesaj sits k minutes back.
  const latest = now.getTime() - 60_000;
  [...planned]
    .sort((a, b) => b.at - a.at)
    .forEach((m, k) => (m.at = Math.min(m.at, latest - k * 60_000)));
  const iso = (ms: number) => new Date(ms).toISOString();
  // Read a little after it arrived (the reply, or 20 minutes), never after now.
  const readAt = (m: Planned) => {
    const next = planned.filter((o) => o.pid === m.pid && o.at > m.at).sort((a, b) => a.at - b.at)[0];
    return iso(Math.min(next ? next.at : m.at + 20 * 60_000, latest));
  };

  // The Fișe get their Cont de pacient: the bind trigger (0120) links them.
  const accounts = new Map(planned.map((m) => [m.pid, m.account]));
  await runWithPracticeContext(ownerCtx, async (tx) => {
    for (const [pid, account] of accounts) {
      await tx.execute(sql`update tier2.patients set clerk_user_id = ${account} where id = ${pid} and clerk_user_id is null`);
    }
  });

  // Each account writes its Mesaje in one transaction; the replies it has
  // opened are marked read after the Recepție's transaction below.
  for (const [pid, account] of accounts) {
    const mine = planned.filter((m) => m.pid === pid);
    await runWithPatientContext({ clerkUserId: account }, async (tx) => {
      await insertRows(
        tx,
        "tier2.patient_messages",
        mine
          .filter((m) => m.from === "patient")
          .map((m) => ({
            id: m.id,
            practice_id: ctx.practiceId,
            patient_id: pid,
            author: "patient",
            author_clerk_user_id: account,
            body: m.body,
            created_at: iso(m.at),
          })),
      );
    });
  }

  await runWithPracticeContext(receptionCtx, async (tx) => {
    await insertRows(
      tx,
      "tier2.patient_messages",
      planned
        .filter((m) => m.from === "practice")
        .map((m) => ({
          id: m.id,
          practice_id: ctx.practiceId,
          patient_id: m.pid,
          author: "practice",
          author_member_id: personas.reception,
          body: m.body,
          created_at: iso(m.at),
        })),
    );
    // The Recepție has opened these Pacient Mesaje.
    for (const m of planned.filter((x) => x.from === "patient" && x.read)) {
      await tx.execute(sql`update tier2.patient_messages set read_at = ${readAt(m)} where id = ${m.id}`);
    }
  });

  // The Pacient has opened these replies (one transaction per account).
  const opened = planned.filter((x) => x.from === "practice" && x.read);
  for (const account of new Set(opened.map((m) => m.account))) {
    await runWithPatientContext({ clerkUserId: account }, async (tx) => {
      for (const m of opened.filter((x) => x.account === account)) {
        await tx.execute(sql`update tier2.patient_messages set read_at = ${readAt(m)} where id = ${m.id}`);
      }
    });
  }
}

// ---------------------------------------------------------------------------

/**
 * This cabinet's identity slot (identity.ts derives CNPs and phones from it),
 * claimed in tier1.demo_identity_slot (0106) so two live demo cabinets never
 * share a patient identity. A cabinet keeps its slot for life (the nightly
 * reset re-seeds into the same one); a new cabinet starts at its rank among
 * demo practices and takes the first free slot from there.
 */
async function demoSlot(practiceId: string): Promise<number> {
  const mine = async () =>
    ((await db1.execute(sql`
      select slot from tier1.demo_identity_slot where practice_id = ${practiceId}
    `)) as unknown as { slot: number }[])[0]?.slot;
  const held = await mine();
  if (held !== undefined) return held;
  const [{ n: rank }] = (await db1.execute(sql`
    select count(*)::int as n
    from tier1.practices p, tier1.practices me
    where me.id = ${practiceId}
      and p.demo_owner is not null
      and (p.created_at, p.id) < (me.created_at, me.id)
  `)) as unknown as { n: number }[];
  for (let slot = rank; slot <= MAX_DEMO_SLOT; slot++) {
    const claimed = (await db1.execute(sql`
      insert into tier1.demo_identity_slot (slot, practice_id)
      values (${slot}, ${practiceId})
      on conflict do nothing
      returning slot
    `)) as unknown as { slot: number }[];
    if (claimed.length > 0) return slot;
    // Our own claim, made by a concurrent seed of this same cabinet.
    const raced = await mine();
    if (raced !== undefined) return raced;
  }
  throw new Error("demo: no free identity slot");
}


/** Insert the documented + the agenda patients; returns their identities. */
async function writePatients(
  bp: Blueprint,
  ctx: RecordContext,
  patientId: Map<string, string>,
  slot: number,
  ownerCtx: PracticeContext,
  now: Date,
): Promise<Map<string, Identity>> {
  const todayYear = Number(bp.todayDate.slice(0, 4));
  const identities = new Map<string, Identity>();
  const phones = patientPhones(bp, slot);
  const rows = emptyIdentityRows();
  for (const p of bp.patients) {
    // A child's contact is the parent: the e-mail is on the parent's name.
    const parent = p.guardian ? p.guardian.name.split(" ") : null;
    const identity: Identity = {
      cnp: demoCnp({ dob: ctx.date(p.dob), sex: p.sex, cnas: p.cnas, slot }),
      phone: phones.get(p.key)!,
      email: parent ? demoEmail(parent[parent.length - 1], parent[0]) : demoEmail(p.familyName, p.firstName),
    };
    identities.set(p.key, identity);
    documentedIdentityRows(ctx, p, patientId.get(p.key)!, identity, rows);
  }
  for (const a of bp.agenda) {
    const identity: Identity = {
      cnp: demoCnp({ dob: ctx.date(a.dob), sex: a.sex, cnas: a.cnas, slot }),
      phone: phones.get(`a${a.index}`)!,
      email: demoEmail(a.familyName, a.firstName),
    };
    identities.set(`a${a.index}`, identity);
    agendaIdentityRows(ctx, a, patientId.get(`a${a.index}`)!, identity, todayYear, rows);
  }
  // Scenario patients (#19). Today's Pacient sosit was registered at the desk
  // just before the appointment, and never after now.
  const direct = directArrival(bp);
  for (const s of bp.scenarios) {
    const registered =
      direct && refKey(direct.patient) === s.key
        ? minutesBefore(earliest(ctx.instant(direct.at), now.toISOString()), 5)
        : ctx.instant({ day: -s.registeredDaysAgo, time: "10:00" });
    scenarioIdentityRows(
      ctx,
      s,
      patientId.get(s.key)!,
      {
        cnp: s.hasCnp && s.dob !== null ? demoCnp({ dob: ctx.date(s.dob), sex: s.sex, cnas: s.cnas, slot }) : null,
        phone: phones.get(s.key) ?? null,
        email: s.hasEmail ? demoEmail(s.familyName, s.firstName) : null,
      },
      registered,
      rows,
    );
  }
  await runWithPracticeContext(ownerCtx, async (tx) => {
    // App-generated ids, no RETURNING: RLS cannot see a patient inside
    // its own insert. created_by_practice_id is immutable afterwards.
    await insertRows(tx, "tier2.patients", rows.patients);
    await insertRows(tx, "tier2.practice_patient", rows.practicePatient);
    await insertRows(tx, "tier2.consents", rows.consents);
    await insertRows(tx, "tier2.patient_insurance", rows.insurance);
  });
  return identities;
}

/** The two draft_ready consultations: visit, transcript, draft, pending fields. */
async function writeDrafts(
  tx: Tier2Tx,
  bp: Blueprint,
  ctx: RecordContext,
  physician: DemoPhysicianKey,
  patientId: Map<string, string>,
  appointment: Map<string, SeededAppointment>,
): Promise<void> {
  const physicianId = ctx.physicianId[physician];
  const visits: Row[] = [];
  const transcripts: Row[] = [];
  const drafts: Row[] = [];
  const fields: Row[] = [];
  for (const d of bp.drafts.filter((x) => x.physician === physician)) {
    const appt = appointment.get(d.appointmentRef)!;
    const visitId = ctx.newId();
    const transcriptId = ctx.newId();
    const readyAt = new Date(new Date(appt.endsAt).getTime() + 4 * 60_000).toISOString();
    visits.push({
      id: visitId,
      practice_id: ctx.practiceId,
      physician_id: physicianId,
      patient_id: patientId.get(d.patientKey)!,
      appointment_id: appt.id,
      note_template_version_id: ctx.noteTemplateVersionId[physician],
      status: "draft_ready",
      started_at: appt.startsAt,
      ended_at: appt.endsAt,
      draft_ready_at: readyAt,
      specialty_code: physician === "owner" ? "cardiologie" : "medicina_familie",
      setting: "office",
      recording_consent_shown: true,
      created_at: appt.startsAt,
      updated_at: readyAt,
    });
    transcripts.push({
      id: transcriptId,
      visit_id: visitId,
      practice_id: ctx.practiceId,
      physician_id: physicianId,
      raw_text: d.transcript,
      redacted_text: d.transcript,
      redaction_map: json([]),
      created_at: readyAt,
      updated_at: readyAt,
    });
    drafts.push({
      id: ctx.newId(),
      visit_id: visitId,
      practice_id: ctx.practiceId,
      physician_id: physicianId,
      transcript_id: transcriptId,
      created_at: readyAt,
      updated_at: readyAt,
    });
    fields.push(
      ...noteFieldRows({
        physician,
        visitId,
        practiceId: ctx.practiceId,
        physicianId,
        values: Object.fromEntries(Object.entries(d.fields).map(([k, f]) => [k, f.value])),
        mode: {
          kind: "draft",
          at: readyAt,
          meta: Object.fromEntries(
            Object.entries(d.fields).map(([k, f]) => [k, { confidence: f.confidence, evidence: f.evidence }]),
          ),
        },
        newId: ctx.newId,
      }),
    );
  }
  await insertRows(tx, "tier2.visits", visits);
  await insertRows(tx, "tier2.transcripts", transcripts);
  await insertRows(tx, "tier2.note_drafts", drafts);
  await insertRows(tx, "tier2.visit_note_field", fields);
}

async function writeActivity(
  tx: Tier2Tx,
  bp: Blueprint,
  ctx: RecordContext,
  patientId: Map<string, string>,
  identities: Map<string, Identity>,
  appointment: Map<string, SeededAppointment>,
  intakeVersionId: string,
  scenario: { callerPhone: string; personas: DemoPersonaIds },
): Promise<void> {
  const at = ctx.instant;
  const plus = (iso: string, minutes: number) => new Date(new Date(iso).getTime() + minutes * 60_000).toISOString();

  await insertRows(
    tx,
    "tier2.tasks",
    bp.tasks.map((t) => {
      const created = at(t.createdAt);
      const resolved = t.status === "done" ? plus(created, 90) : null;
      return {
        id: ctx.newId(),
        practice_id: ctx.practiceId,
        assignee_role: t.assigneeRole,
        physician_id: t.physician ? ctx.physicianId[t.physician] : null,
        patient_id: t.patientKey ? patientId.get(t.patientKey)! : null,
        source: t.source,
        detail: json({
          reason: t.reason,
          ...(t.patientKey ? { patientPhone: identities.get(t.patientKey)!.phone } : {}),
        }),
        status: t.status,
        resolved_by: resolved ? ctx.physicianId[t.physician ?? "owner"] : null,
        resolved_at: resolved,
        created_at: created,
        updated_at: resolved ?? created,
      };
    }),
  );

  // Pending on purpose: the reconciliation the physician demonstrates.
  await insertRows(
    tx,
    "tier2.patient_proposed_update",
    bp.proposals.map((p) => ({
      id: ctx.newId(),
      patient_id: patientId.get(p.patientKey)!,
      practice_id: ctx.practiceId,
      target: p.target,
      payload: json(p.newPhone ? { ...p.payload, phone: scenario.callerPhone } : p.payload),
      submitted_at: at(p.submittedAt),
      status: "pending",
    })),
  );

  // Posibil duplicat pairs, as the system flagged them (patient_a < patient_b).
  await insertRows(
    tx,
    "tier2.patient_duplicates",
    bp.duplicates.map((d) => {
      const [a, b] = [patientId.get(d.a)!, patientId.get(d.b)!].sort();
      return {
        id: ctx.newId(),
        practice_id: ctx.practiceId,
        patient_a: a,
        patient_b: b,
        source: "system",
        reason: d.reason,
        status: d.status,
        flagged_by: null,
        created_at: at(d.flaggedAt),
        resolved_by: d.resolvedBy ? scenario.personas[d.resolvedBy] : null,
        resolved_at: d.resolvedAt ? at(d.resolvedAt) : null,
      };
    }),
  );

  // Pre-visit answers, on the patient's next appointment (today's, for the
  // scribe patients).
  const todayStart = instantOf(bp.todayDate, { day: 0, time: "00:00" }).toISOString();
  const rows: Row[] = [];
  for (const i of bp.intake) {
    const pid = patientId.get(i.patientKey)!;
    const next = [...appointment.values()]
      .filter((a) => a.patientRef === pid && a.startsAt >= todayStart)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
    if (!next) continue;
    rows.push({
      id: ctx.newId(),
      practice_id: ctx.practiceId,
      appointment_ref: next.id,
      template_version_id: intakeVersionId,
      responses: json(i.answers),
      submitted_at: at(i.submittedAt),
    });
  }
  await insertRows(tx, "tier2.intake_responses", rows);
}

/** Today's «direct» appointment (Pacient sosit), if the calendar placed one. */
const directArrival = (bp: Blueprint) => bp.appointments.find((a) => a.channel === "direct");
const earliest = (a: string, b: string) => (a < b ? a : b);
const minutesBefore = (iso: string, minutes: number) => new Date(new Date(iso).getTime() - minutes * 60_000).toISOString();

/** The consents Pacient sosit signs on the reception tablet; the rest waits. */
const SIGNED_ON_TABLET = [
  { starter: "consent_gdpr_contact", kind: "gdpr_contact" },
  { starter: "consent_audio_recording", kind: "audio_recording" },
] as const;

/**
 * «Pacient sosit» (#19): the forms of today's 'direct' appointment, assigned
 * by the app's own engine with no invitation (as a 'direct' booking does).
 * The two consents taken at the desk are signed on the tablet, so the forms
 * are in progress: what is left can be filled anywhere.
 */
async function writeDirectArrivalForms(
  bp: Blueprint,
  ctx: RecordContext,
  ownerCtx: PracticeContext,
  patientId: Map<string, string>,
  appointment: Map<string, SeededAppointment>,
  templateId: Record<string, string>,
  now: Date,
): Promise<void> {
  const direct = directArrival(bp);
  if (!direct) return;
  const appt = appointment.get(direct.ref)!;
  const pid = patientId.get(refKey(direct.patient))!;
  await assignForAppointment({ practiceId: ctx.practiceId, appointmentId: appt.id, patientId: pid, invite: false });
  const signedAt = earliest(appt.startsAt, now.toISOString());
  await runWithPracticeContext(ownerCtx, async (tx) => {
    for (const { starter, kind } of SIGNED_ON_TABLET) {
      const done = (await tx.execute(sql`
        update tier2.form_assignment
        set status = 'completed', completed_at = ${signedAt}, completed_by = 'patient', channel = 'kiosk'
        where appointment_ref = ${appt.id} and form_template_ref = ${templateId[starter]}
        returning id
      `)) as unknown as { id: string }[];
      // The consent record goes with the completion, as on the tablet. The
      // isolation test fails if the engine stops assigning these.
      if (done.length > 0) {
        await insertRows(tx, "tier2.consents", consentRows(ctx, pid, signedAt, ctx.physicianId[direct.physician], [kind]));
      }
    }
  });
}
