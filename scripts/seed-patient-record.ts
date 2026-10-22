// Test data only: refuses to run against production (scripts/lib/refuse-production.ts).
// Must stay the FIRST import, so it runs before any database client loads.
import "./lib/refuse-production";

import { createHash, randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { isValidCnp } from "@/lib/cnp";
import { runWithPracticeContext, type Tier2Tx } from "@/lib/db/session";

import { EXTRAS } from "./patient-record-extras";
import { PROFILES } from "./patient-record-profiles";

// Fills ONE patient's clinical record so every tab of /patients/[id] has real
// content: fișa medicală, analize, tratamente, istoric vizite, documente,
// consimțăminte. The clinical story comes from patient-record-profiles.ts,
// keyed by the patient's full name — add a profile there to seed someone new.
//
// PHYSICIAN-SCOPED BY DESIGN: notes, prescriptions, lab results and documents
// are visible only to the physician whose member id is on the row (RLS, not a
// filter). Everything is written under --doctor's member id so that doctor
// sees a complete record when they open it.
//
// Idempotent: every insert is guarded by a SELECT, because tier2.notes,
// prescriptions and prescription_line carry immutability triggers — a second
// run must not attempt an UPDATE, and cannot delete either (no DELETE policy).
//
// Run: node --env-file=.env.local --import tsx scripts/seed-patient-record.ts
//      [--patient "Alexandru Ciobanu"] [--doctor "Sorin Cristescu"]
//      [--practice "Cabinet Dr. House"]

const PATIENT_NAME = argOf("patient") ?? "Alexandru Ciobanu";
const DOCTOR_NAME = argOf("doctor") ?? "Sorin Cristescu";
const PRACTICE_NAME = argOf("practice") ?? "Cabinet Dr. House";

function argOf(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const tally: Record<string, number> = {};
const count = (what: string, n = 1) => {
  tally[what] = (tally[what] ?? 0) + n;
};

async function rows<T>(tx: Tier2Tx, q: ReturnType<typeof sql>): Promise<T[]> {
  return (await tx.execute(q)) as unknown as T[];
}

const at = (iso: string) => new Date(iso).toISOString();

const P = PROFILES[PATIENT_NAME];
if (!P) {
  throw new Error(
    `no profile for "${PATIENT_NAME}" — known: ${Object.keys(PROFILES).join(", ")}`,
  );
}
const VISITS = P.visits;
// When the patient first sat in the cabinet: insurance check, anamnesis,
// consents and the like are all recorded around the first visit.
const firstSeen = new Date(VISITS[0].date).getTime();
const atFirst = (minutes: number) => new Date(firstSeen + minutes * 60_000).toISOString();

async function main() {
  // --- resolve patient + practice + physician ------------------------------
  const { db1 } = await import("@/lib/db/tier1/client");
  const { members, practices } = await import("@/lib/db/tier1/schema");
  const { eq, and } = await import("drizzle-orm");

  // tier1 first (no RLS), then the patient is read INSIDE that practice's
  // context — the same order q.ts uses. Reading tier2 before knowing the
  // practice would need an admin connection that bypasses RLS, which a seed
  // script has no business holding.
  const [practice] = await db1
    .select({ id: practices.id, name: practices.name })
    .from(practices)
    .where(eq(practices.name, PRACTICE_NAME))
    .limit(1);
  if (!practice) throw new Error(`practice not found: ${PRACTICE_NAME}`);
  const practiceId = practice.id;

  const [doctor] = await db1
    .select({ id: members.id, name: members.displayName })
    .from(members)
    .where(
      and(
        eq(members.practiceId, practiceId),
        eq(members.role, "physician"),
        eq(members.displayName, DOCTOR_NAME),
      ),
    );
  if (!doctor) throw new Error(`physician "${DOCTOR_NAME}" not found in ${practice.name}`);

  const ctx: PracticeContext = {
    practiceId,
    memberId: doctor.id,
    isAdmin: false,
    clinicalRole: "physician",
  };

  const patient = await runWithPracticeContext(ctx, async (tx) => {
    const found = await rows<{ id: string; full_name: string }>(
      tx,
      sql`select id, full_name from tier2.patients
          where full_name = ${PATIENT_NAME} and created_by_practice_id = ${practiceId}
          limit 1`,
    );
    return found[0];
  });
  if (!patient) throw new Error(`patient not found in ${practice.name}: ${PATIENT_NAME}`);

  console.log(`Patient : ${patient.full_name} (${patient.id})`);
  console.log(`Practice: ${practice.name} (${practiceId})`);
  console.log(`Doctor  : ${doctor.name} (${doctor.id})\n`);

  // The clinical note template this practice actually uses — the visit and the
  // note both point at its version id.
  const { formTemplates, formTemplateVersions } = await import("@/lib/db/tier1/schema");
  const [tplVersion] = await db1
    .select({ id: formTemplateVersions.id })
    .from(formTemplateVersions)
    .innerJoin(formTemplates, eq(formTemplates.id, formTemplateVersions.templateId))
    .where(
      and(
        eq(formTemplates.practiceId, practiceId),
        eq(formTemplates.kind, "clinical_note"),
        eq(formTemplates.status, "active"),
      ),
    )
    .orderBy(formTemplateVersions.version)
    .limit(1);
  if (!tplVersion) throw new Error("no active clinical_note template version for this practice");

  // ICD-10 labels are tier1 and the tier2 worker role has NO grant on that
  // schema — a join from inside the practice context fails with "permission
  // denied for schema tier1". Resolve them here, carry them in.
  const { icd10Codes } = await import("@/lib/db/tier1/schema");
  const { inArray } = await import("drizzle-orm");
  const wanted = [...new Set(VISITS.flatMap((v) => v.diagnoses.map((d) => d.code)))];
  const labelRows = await db1
    .select({ code: icd10Codes.code, label: icd10Codes.labelRo })
    .from(icd10Codes)
    .where(inArray(icd10Codes.code, wanted));
  const icdLabel = new Map(labelRows.map((r) => [r.code, r.label]));

  await runWithPracticeContext(ctx, async (tx) => {
    // --- demographics: make the identity look like a real chart ------------
    const demo = P.demographics;
    await tx.execute(sql`
      update tier2.patients set
        sex = coalesce(sex, ${demo.sex}),
        date_of_birth = coalesce(date_of_birth, ${demo.dob ?? null}::date),
        cnp = coalesce(cnp, ${demo.cnp ?? null}),
        citizenship = coalesce(citizenship, 'română'),
        id_doc_type = coalesce(id_doc_type, 'CI'),
        id_doc_number = coalesce(id_doc_number, ${demo.idDoc}),
        address_line = coalesce(address_line, ${demo.address}),
        address_city = coalesce(address_city, ${demo.city}),
        address_county = coalesce(address_county, ${demo.county}),
        address_postcode = coalesce(address_postcode, ${demo.postcode})
      where id = ${patient.id}
    `);
    // cnp_valid gates the partial unique index on cnp (0061) — set it from the
    // same checksum the app uses, never assumed.
    const [{ cnp } = { cnp: null }] = await rows<{ cnp: string | null }>(
      tx,
      sql`select cnp from tier2.patients where id = ${patient.id}`,
    );
    if (cnp) {
      await tx.execute(sql`
        update tier2.patients set cnp_valid = coalesce(cnp_valid, ${isValidCnp(cnp)})
        where id = ${patient.id}
      `);
    }
    count("demographics enriched");

    // --- practice link ------------------------------------------------------
    await tx.execute(sql`
      insert into tier2.practice_patient
        (practice_id, patient_id, first_seen_at, last_seen_at, family_doctor, internal_code, status)
      values (${practiceId}, ${patient.id}, ${at(VISITS[0].date)},
              ${at(VISITS[VISITS.length - 1].date)}, ${P.familyDoctor}, ${P.internalCode}, 'active')
      on conflict (practice_id, patient_id) do update
        set last_seen_at = excluded.last_seen_at, status = 'active'
    `);
    count("practice link");

    // --- insurance ----------------------------------------------------------
    const ins = await rows<{ id: string }>(
      tx,
      sql`select id from tier2.patient_insurance where patient_id = ${patient.id} and practice_id = ${practiceId} limit 1`,
    );
    if (ins.length === 0) {
      await tx.execute(sql`
        insert into tier2.patient_insurance
          (id, patient_id, practice_id, insured, house_code, category, valid_from,
           verified_at, verified_source, recorded_by, recorded_at)
        values (${randomUUID()}, ${patient.id}, ${practiceId}, true, ${P.insurance.house},
                ${P.insurance.category}, ${P.insurance.validFrom}::date, ${atFirst(-10)},
                'CNAS PIAS', ${doctor.id}, ${atFirst(-10)})
      `);
      count("insurance");
    }

    // --- allergies ----------------------------------------------------------
    for (const a of P.allergies) {
      const have = await rows<{ id: string }>(
        tx,
        sql`select id from tier2.patient_allergy
            where patient_id = ${patient.id} and practice_id = ${practiceId}
              and allergen_text = ${a.text} and status = 'active' limit 1`,
      );
      if (have.length > 0) continue;
      await tx.execute(sql`
        insert into tier2.patient_allergy
          (id, patient_id, practice_id, allergen_text, allergen_type, reaction_text,
           severity, onset_date, notes, status, source, recorded_by, recorded_at,
           confirmed_by, confirmed_at)
        values (${randomUUID()}, ${patient.id}, ${practiceId}, ${a.text}, ${a.type},
                ${a.reaction}, ${a.severity}, ${a.onset}::date, ${a.notes}, 'active',
                ${a.source}, ${doctor.id}, ${atFirst(5)},
                ${a.confirmed ? doctor.id : null}, ${a.confirmed ? atFirst(5) : null})
      `);
      count("allergies");
    }

    // --- history items ------------------------------------------------------
    for (const h of P.history) {
      const have = await rows<{ id: string }>(
        tx,
        sql`select id from tier2.patient_history_item
            where patient_id = ${patient.id} and practice_id = ${practiceId}
              and description = ${h.description} limit 1`,
      );
      if (have.length > 0) continue;
      await tx.execute(sql`
        insert into tier2.patient_history_item
          (id, patient_id, practice_id, category, icd10_code, description, onset_date,
           status, source, recorded_by, recorded_at, confirmed_by, confirmed_at)
        values (${randomUUID()}, ${patient.id}, ${practiceId}, ${h.category}, ${h.icd10},
                ${h.description}, ${h.onset}::date, 'active', 'physician',
                ${doctor.id}, ${atFirst(10)},
                ${doctor.id}, ${atFirst(10)})
      `);
      count("history items");
    }

    // --- current medication list (cumulative, distinct from prescriptions) --
    for (const m of P.meds) {
      const have = await rows<{ id: string }>(
        tx,
        // Any status: the extras pass may have STOPPED this row (a dose that
        // changed), and re-inserting it active would resurrect it on every run.
        sql`select id from tier2.patient_medication
            where patient_id = ${patient.id} and practice_id = ${practiceId}
              and free_text = ${m.name} limit 1`,
      );
      if (have.length > 0) continue;
      await tx.execute(sql`
        insert into tier2.patient_medication
          (id, patient_id, practice_id, free_text, dci, dose, frequency, route,
           started_on, prescribed_externally, status, source, recorded_by, recorded_at,
           confirmed_by, confirmed_at)
        values (${randomUUID()}, ${patient.id}, ${practiceId}, ${m.name}, ${m.dci},
                ${m.dose}, ${m.freq}, 'orală', ${m.from}::date, false, 'active',
                'prescription', ${doctor.id}, ${at(`${m.from}T12:00:00+03:00`)},
                ${doctor.id}, ${at(`${m.from}T12:00:00+03:00`)})
      `);
      count("medications");
    }

    // A supplement the patient declared themselves — shows the "De la pacient"
    // provenance next to physician-recorded rows.
    const sp = P.supplement;
    const supp = sp
      ? await rows<{ id: string }>(
          tx,
          sql`select id from tier2.patient_supplement where patient_id = ${patient.id}
              and practice_id = ${practiceId} and free_text = ${sp.text} limit 1`,
        )
      : [];
    if (sp && supp.length === 0) {
      await tx.execute(sql`
        insert into tier2.patient_supplement
          (id, patient_id, practice_id, free_text, dose, started_on, status, source,
           recorded_by, recorded_at)
        values (${randomUUID()}, ${patient.id}, ${practiceId}, ${sp.text}, ${sp.dose},
                ${sp.from}::date, 'active', 'patient_declared', null, ${at(sp.recordedAt)})
      `);
      count("supplements");
    }

    // --- visits + notes + prescriptions -------------------------------------
    const noteIdByVisit: string[] = [];
    const visitIdByIndex: string[] = [];
    for (const v of VISITS) {
      const startedAt = at(v.date);
      const endedAt = at(new Date(new Date(v.date).getTime() + 30 * 60_000).toISOString());

      const existing = await rows<{ id: string }>(
        tx,
        sql`select id from tier2.visits
            where patient_id = ${patient.id} and practice_id = ${practiceId}
              and started_at = ${startedAt}::timestamptz limit 1`,
      );
      const visitId = existing[0]?.id ?? randomUUID();
      if (existing.length === 0) {
        await tx.execute(sql`
          insert into tier2.visits
            (id, practice_id, physician_id, patient_id, note_template_version_id,
             status, started_at, ended_at, specialty_code, setting, reason_text,
             recording_consent_shown, confirmed_by, confirmed_at, created_at, updated_at)
          values (${visitId}, ${practiceId}, ${doctor.id}, ${patient.id}, ${tplVersion.id},
                  'confirmed', ${startedAt}::timestamptz, ${endedAt}::timestamptz,
                  'cardiologie', 'office', ${v.reason}, true,
                  ${doctor.id}, ${endedAt}::timestamptz, ${startedAt}::timestamptz, ${endedAt}::timestamptz)
        `);
        count("visits");
      }

      // Vitals (one row per visit, PK on visit_id).
      await tx.execute(sql`
        insert into tier2.visit_vitals
          (visit_id, practice_id, patient_id, systolic_mmhg, diastolic_mmhg,
           heart_rate_bpm, temperature_c, spo2_percent, weight_kg, height_cm, bmi,
           measured_at, recorded_by, confirmed_by, confirmed_at)
        values (${visitId}, ${practiceId}, ${patient.id}, ${v.vitals.sys}, ${v.vitals.dia},
                ${v.vitals.hr}, ${v.vitals.temp}, ${v.vitals.spo2}, ${v.vitals.weight},
                ${v.vitals.height},
                ${Number((v.vitals.weight / (v.vitals.height / 100) ** 2).toFixed(2))},
                ${startedAt}::timestamptz, ${doctor.id}, ${doctor.id}, ${endedAt}::timestamptz)
        on conflict (visit_id) do nothing
      `);
      count("vitals");

      // Coded diagnoses for the visit.
      for (const d of v.diagnoses) {
        await tx.execute(sql`
          insert into tier2.visit_diagnosis
            (id, visit_id, practice_id, icd10_code, icd10_label, rank, certainty,
             confirmed_by, confirmed_at, created_at)
          values (${randomUUID()}, ${visitId}, ${practiceId}, ${d.code},
                  ${icdLabel.get(d.code) ?? d.code}, ${d.rank}, ${d.certainty},
                  ${doctor.id}, ${endedAt}::timestamptz, ${endedAt}::timestamptz)
          on conflict (visit_id, icd10_code) do nothing
        `);
        count("diagnoses");
      }

      // The confirmed note. IMMUTABLE once written — guarded, never updated.
      const haveNote = await rows<{ id: string }>(
        tx,
        sql`select id from tier2.notes where visit_id = ${visitId} limit 1`,
      );
      const noteId = haveNote[0]?.id ?? randomUUID();
      if (haveNote.length === 0) {
        await tx.execute(sql`
          insert into tier2.notes
            (id, visit_id, practice_id, physician_id, patient_id, template_version_id,
             fields, icd10_codes, confirmed_by, confirmed_at, created_at)
          values (${noteId}, ${visitId}, ${practiceId}, ${doctor.id}, ${patient.id},
                  ${tplVersion.id}, ${JSON.stringify(v.fields)}::jsonb,
                  ${sql.raw(`ARRAY[${v.icd10.map((c) => `'${c}'`).join(",")}]::text[]`)},
                  ${doctor.id}, ${endedAt}::timestamptz, ${endedAt}::timestamptz)
        `);
        count("notes");
      }
      noteIdByVisit.push(noteId);
      visitIdByIndex.push(visitId);

      // Structured field rows, mirroring the note — this is what the visit
      // surface renders field by field.
      for (const [key, value] of Object.entries(v.fields)) {
        const isNum = typeof value === "number";
        await tx.execute(sql`
          insert into tier2.visit_note_field
            (id, visit_id, practice_id, physician_id, field_key, field_type,
             value_text, value_num, status, ai_suggested, confirmed_by, confirmed_at,
             created_at, updated_at)
          values (${randomUUID()}, ${visitId}, ${practiceId}, ${doctor.id}, ${key},
                  ${isNum ? "number" : "textarea"},
                  ${isNum ? null : String(value)}, ${isNum ? value : null},
                  'confirmed', false, ${doctor.id}, ${endedAt}::timestamptz,
                  ${endedAt}::timestamptz, ${endedAt}::timestamptz)
          on conflict (visit_id, field_key) do nothing
        `);
      }
      count("note fields", Object.keys(v.fields).length);

      // Prescription + lines. Also immutable — guarded.
      const haveRx = await rows<{ id: string }>(
        tx,
        sql`select id from tier2.prescriptions where note_id = ${noteId} limit 1`,
      );
      if (haveRx.length === 0 && v.rx.length > 0) {
        const rxId = randomUUID();
        await tx.execute(sql`
          insert into tier2.prescriptions
            (id, note_id, practice_id, physician_id, patient_id, visit_id, kind,
             issued_at, confirmed_by, confirmed_at, created_at)
          values (${rxId}, ${noteId}, ${practiceId}, ${doctor.id}, ${patient.id},
                  ${visitId}, 'compensated', ${endedAt}::timestamptz, ${doctor.id},
                  ${endedAt}::timestamptz, ${endedAt}::timestamptz)
        `);
        count("prescriptions");
        for (let i = 0; i < v.rx.length; i++) {
          const line = v.rx[i];
          await tx.execute(sql`
            insert into tier2.prescription_line
              (id, prescription_id, practice_id, physician_id, patient_id, line_no,
               commercial_name, dci, dose, frequency, duration_text, duration_days,
               quantity, route, sublist, confirmed, confirmed_by, confirmed_at, created_at)
            values (${randomUUID()}, ${rxId}, ${practiceId}, ${doctor.id}, ${patient.id},
                    ${i + 1}, ${line.name}, ${line.dci}, ${line.dose}, ${line.freq},
                    ${`${line.days} de zile`}, ${line.days}, ${line.days}, 'orală', 'C1',
                    true, ${doctor.id}, ${endedAt}::timestamptz, ${endedAt}::timestamptz)
          `);
          count("prescription lines");
        }
      }
    }

    // --- lab documents + results --------------------------------------------
    for (let p = 0; p < P.labs.length; p++) {
      const panel = P.labs[p];
      const createdAt = at(`${panel.collected}T16:30:00+03:00`);
      const haveDoc = await rows<{ id: string }>(
        tx,
        sql`select id from tier2.lab_documents
            where patient_id = ${patient.id} and file_name = ${panel.doc} limit 1`,
      );
      const docId = haveDoc[0]?.id ?? randomUUID();
      if (haveDoc.length === 0) {
        // ponytail: metadata only, no blob in storage — the list renders, the
        // download 404s. Seeding a real PDF is a storage concern, not a data one.
        await tx.execute(sql`
          insert into tier2.lab_documents
            (id, practice_id, patient_id, physician_id, file_name, content_type,
             byte_size, storage_path, kind, source, sha256, reviewed_by, reviewed_at,
             created_at, updated_at)
          values (${docId}, ${practiceId}, ${patient.id}, ${doctor.id}, ${panel.doc},
                  'application/pdf', ${180_000 + p * 12_500},
                  ${`lab/${practiceId}/${patient.id}/${docId}.pdf`}, 'lab_report', 'lab',
                  ${createHash("sha256").update(panel.doc).digest("hex")},
                  ${doctor.id}, ${createdAt}::timestamptz, ${createdAt}::timestamptz,
                  ${createdAt}::timestamptz)
        `);
        count("lab documents");
      }

      for (const [name, value, unit, range] of panel.results) {
        const have = await rows<{ id: string }>(
          tx,
          sql`select id from tier2.lab_results
              where patient_id = ${patient.id} and test_name = ${name}
                and collected_at = ${panel.collected}::date limit 1`,
        );
        if (have.length > 0) continue;
        await tx.execute(sql`
          insert into tier2.lab_results
            (id, practice_id, patient_id, physician_id, test_name, performed_by_lab,
             collected_at, value_text, unit, reference_range, source, status,
             confirmed_at, source_document_id, created_at, updated_at)
          values (${randomUUID()}, ${practiceId}, ${patient.id}, ${doctor.id}, ${name},
                  ${panel.lab}, ${panel.collected}::date, ${value}, ${unit}, ${range},
                  'manual', 'confirmed', ${createdAt}::timestamptz, ${docId},
                  ${createdAt}::timestamptz, ${createdAt}::timestamptz)
        `);
        count("lab results");
      }
    }

    // --- issued documents (Documente tab) -----------------------------------
    // The profile's own visits, by profile index — a visit the patient already
    // had (a booking from the calendar seed, say) must not shift d.visit.
    const visitIds = visitIdByIndex.map((id) => ({ id }));
    for (const d of P.issued) {
      const have = await rows<{ id: string }>(
        tx,
        sql`select id from tier2.lab_documents where patient_id = ${patient.id}
            and file_name = ${d.name} limit 1`,
      );
      if (have.length > 0) continue;
      const id = randomUUID();
      await tx.execute(sql`
        insert into tier2.lab_documents
          (id, practice_id, patient_id, physician_id, file_name, content_type,
           byte_size, storage_path, kind, visit_id, source, sha256,
           reviewed_by, reviewed_at, created_at, updated_at)
        values (${id}, ${practiceId}, ${patient.id}, ${doctor.id}, ${d.name},
                'application/pdf', ${64_000}, ${`documents/${practiceId}/${patient.id}/${id}.pdf`},
                'issued_document', ${visitIds[d.visit]?.id ?? null}, 'practice',
                ${createHash("sha256").update(d.name).digest("hex")},
                ${doctor.id}, ${at(d.at)}::timestamptz, ${at(d.at)}::timestamptz, ${at(d.at)}::timestamptz)
      `);
      count("issued documents");
    }

    // --- a referral letter behind one of those documents --------------------
    const ref = P.referral;
    const haveRef = await rows<{ id: string }>(
      tx,
      sql`select id from tier2.referral_letters where patient_id = ${patient.id} limit 1`,
    );
    if (ref && haveRef.length === 0 && visitIds[ref.visit]) {
      await tx.execute(sql`
        insert into tier2.referral_letters
          (id, visit_id, note_id, practice_id, physician_id, patient_id, recipient,
           body, status, kind, is_cnas_form, diagnosis_codes, target_specialty_code,
           target_provider, question_asked, confirmed_by, confirmed_at, issued_at,
           delivered_via, created_at, updated_at)
        values (${randomUUID()}, ${visitIds[ref.visit].id}, ${noteIdByVisit[ref.visit]}, ${practiceId},
                ${doctor.id}, ${patient.id}, ${ref.recipient}, ${ref.body},
                'issued', 'paraclinical', false,
                ${sql.raw(`ARRAY[${ref.codes.map((c) => `'${c}'`).join(",")}]::text[]`)}, null,
                ${ref.provider}, ${ref.question},
                ${doctor.id}, ${at(ref.at)}::timestamptz, ${at(ref.at)}::timestamptz, 'printed',
                ${at(ref.at)}::timestamptz, ${at(ref.at)}::timestamptz)
      `);
      count("referral letters");
    }

    // --- a medical certificate ---------------------------------------------
    const cert = P.certificate;
    const haveCert = await rows<{ id: string }>(
      tx,
      sql`select id from tier2.medical_certificate where patient_id = ${patient.id} limit 1`,
    );
    if (cert && haveCert.length === 0 && visitIds[cert.visit]) {
      await tx.execute(sql`
        insert into tier2.medical_certificate
          (id, visit_id, patient_id, practice_id, physician_id, kind, series, number,
           icd10_code, free_text, status, confirmed_by, confirmed_at, issued_at,
           created_at, updated_at)
        values (${randomUUID()}, ${visitIds[cert.visit].id}, ${patient.id}, ${practiceId},
                ${doctor.id}, ${cert.kind ?? "attestation"}, ${cert.series}, ${cert.number},
                ${cert.icd10}, ${cert.text}, 'issued', ${doctor.id},
                ${at(cert.at)}::timestamptz, ${at(cert.at)}::timestamptz,
                ${at(cert.at)}::timestamptz, ${at(cert.at)}::timestamptz)
      `);
      count("medical certificates");
    }

    // --- visit summary for the latest visit (portal-facing) ------------------
    const last = VISITS.length - 1;
    if (visitIds[last] && noteIdByVisit[last]) {
      await tx.execute(sql`
        insert into tier2.visit_summaries
          (id, visit_id, note_id, practice_id, physician_id, patient_id, summary,
           sent_at, created_at, updated_at)
        values (${randomUUID()}, ${visitIds[last].id}, ${noteIdByVisit[last]}, ${practiceId},
                ${doctor.id}, ${patient.id}, ${P.summary.text},
                ${at(P.summary.at)}::timestamptz, ${at(P.summary.at)}::timestamptz,
                ${at(P.summary.at)}::timestamptz)
        on conflict (visit_id) do nothing
      `);
      count("visit summaries");
    }

    // --- extras: codes + the rows that use end/resolve/refute columns -------
    // See patient-record-extras.ts for why these are separate rows and not
    // values on the current ones.
    const X = EXTRAS[PATIENT_NAME];
    if (X) {
      const affected = (r: unknown) => (r as { count: number }).count;
      const warnIfNone = (r: unknown, what: string) => {
        if (affected(r) === 0) console.warn(`  ! no row matched for ${what}`);
      };

      for (const a of X.allergyCodes) {
        const r = await tx.execute(sql`
          update tier2.patient_allergy set
            allergen_code = coalesce(allergen_code, ${a.code}),
            atc_code = coalesce(atc_code, ${a.atc ?? null}),
            cim_code = coalesce(cim_code, ${a.cim ?? null}),
            reaction_code = coalesce(reaction_code, ${a.reaction})
          where patient_id = ${patient.id} and practice_id = ${practiceId}
            and allergen_text like ${`%${a.match}%`}
        `);
        warnIfNone(r, `allergy "${a.match}"`);
      }
      count("allergy codes", X.allergyCodes.length);

      for (const h of X.historyCodes) {
        const origin = h.originVisit !== undefined ? (visitIdByIndex[h.originVisit] ?? null) : null;
        const r = await tx.execute(sql`
          update tier2.patient_history_item set
            item_code = coalesce(item_code, ${h.itemCode ?? null}),
            origin_visit_id = coalesce(origin_visit_id, ${origin}::uuid)
          where patient_id = ${patient.id} and practice_id = ${practiceId}
            and description like ${`%${h.match}%`}
        `);
        warnIfNone(r, `history "${h.match}"`);
      }
      count("history codes", X.historyCodes.length);

      for (const [name, cim] of Object.entries(X.medCims)) {
        const r = await tx.execute(sql`
          update tier2.patient_medication set cim_code = coalesce(cim_code, ${cim})
          where patient_id = ${patient.id} and practice_id = ${practiceId} and free_text = ${name}
        `);
        warnIfNone(r, `medication "${name}"`);
      }
      count("medication CIM codes", Object.keys(X.medCims).length);

      // Current insurance period: the exemption (where one applies) and the
      // end of the verified validity.
      await tx.execute(sql`
        update tier2.patient_insurance set
          exemption_basis = coalesce(exemption_basis, ${X.insurance.exemption ?? null}),
          valid_to = coalesce(valid_to, ${X.insurance.validTo}::date)
        where patient_id = ${patient.id} and practice_id = ${practiceId}
          and valid_from = ${P.insurance.validFrom}::date
      `);
      const pi = X.pastInsurance;
      await tx.execute(sql`
        insert into tier2.patient_insurance
          (id, patient_id, practice_id, insured, house_code, category, exemption_basis,
           valid_from, valid_to, verified_at, verified_source, recorded_by, recorded_at)
        select ${randomUUID()}, ${patient.id}, ${practiceId}, true, ${pi.house}, ${pi.category},
               ${pi.exemption ?? null}, ${pi.from}::date, ${pi.to}::date, ${at(pi.verifiedAt)},
               'CNAS PIAS', ${doctor.id}, ${at(pi.verifiedAt)}
        where not exists (
          select 1 from tier2.patient_insurance
          where patient_id = ${patient.id} and practice_id = ${practiceId}
            and valid_from = ${pi.from}::date
        )
      `);
      count("insurance periods");

      for (const m of X.stoppedMeds) {
        // Close the live row if the list still carries it; otherwise record
        // the stopped course as history of its own.
        const closed = await tx.execute(sql`
          update tier2.patient_medication set
            status = 'stopped', ended_on = ${m.to}::date,
            cim_code = coalesce(cim_code, ${m.cim ?? null})
          where patient_id = ${patient.id} and practice_id = ${practiceId}
            and free_text = ${m.name} and status = 'active'
        `);
        if (affected(closed) === 0) {
          await tx.execute(sql`
            insert into tier2.patient_medication
              (id, patient_id, practice_id, free_text, cim_code, dci, dose, frequency, route,
               started_on, ended_on, prescribed_externally, status, source, recorded_by,
               recorded_at, confirmed_by, confirmed_at)
            select ${randomUUID()}, ${patient.id}, ${practiceId}, ${m.name}, ${m.cim ?? null},
                   ${m.dci}, ${m.dose}, ${m.freq}, 'orală', ${m.from}::date, ${m.to}::date,
                   ${m.external}, 'stopped', ${m.external ? "physician" : "prescription"},
                   ${doctor.id}, ${atFirst(12)}, ${doctor.id}, ${atFirst(12)}
            where not exists (
              select 1 from tier2.patient_medication
              where patient_id = ${patient.id} and practice_id = ${practiceId}
                and free_text = ${m.name} and status = 'stopped'
            )
          `);
        }
        count("stopped medications");
      }

      for (const m of X.activeMeds) {
        await tx.execute(sql`
          insert into tier2.patient_medication
            (id, patient_id, practice_id, free_text, cim_code, dci, dose, frequency, route,
             started_on, prescribed_externally, status, source, recorded_by, recorded_at,
             confirmed_by, confirmed_at)
          select ${randomUUID()}, ${patient.id}, ${practiceId}, ${m.name}, ${m.cim}, ${m.dci},
                 ${m.dose}, ${m.freq}, 'orală', ${m.from}::date, ${m.external}, 'active',
                 ${m.external ? "physician" : "prescription"}, ${doctor.id},
                 ${at(`${m.from}T12:00:00+03:00`)}, ${doctor.id}, ${at(`${m.from}T12:00:00+03:00`)}
          where not exists (
            select 1 from tier2.patient_medication
            where patient_id = ${patient.id} and practice_id = ${practiceId}
              and free_text = ${m.name}
          )
        `);
        count("added medications");
      }

      const rh = X.resolvedHistory;
      await tx.execute(sql`
        insert into tier2.patient_history_item
          (id, patient_id, practice_id, category, item_code, icd10_code, description,
           onset_date, resolved_date, status, source, origin_visit_id, recorded_by,
           recorded_at, confirmed_by, confirmed_at)
        select ${randomUUID()}, ${patient.id}, ${practiceId}, ${rh.category}, ${rh.itemCode ?? null},
               ${rh.icd10}, ${rh.description}, ${rh.onset}::date, ${rh.resolved}::date,
               'resolved', 'physician',
               ${rh.originVisit !== undefined ? (visitIdByIndex[rh.originVisit] ?? null) : null}::uuid,
               ${doctor.id}, ${atFirst(11)}, ${doctor.id}, ${atFirst(11)}
        where not exists (
          select 1 from tier2.patient_history_item
          where patient_id = ${patient.id} and practice_id = ${practiceId}
            and description = ${rh.description}
        )
      `);
      count("resolved history items");

      // Declared by the patient, refuted by the physician with a reason — the
      // only way an allergy leaves the active list (§7 rule 8; DB-enforced).
      const ra = X.refutedAllergy;
      await tx.execute(sql`
        insert into tier2.patient_allergy
          (id, patient_id, practice_id, allergen_code, atc_code, allergen_text, allergen_type,
           reaction_code, reaction_text, severity, onset_date, notes, status,
           deactivated_by, deactivated_at, deactivation_reason, source, recorded_by, recorded_at)
        select ${randomUUID()}, ${patient.id}, ${practiceId}, ${ra.code ?? null}, ${ra.atc ?? null},
               ${ra.text}, ${ra.type}, ${ra.reactionCode}, ${ra.reaction}, ${ra.severity},
               ${ra.onset}::date, ${ra.notes}, 'refuted', ${doctor.id}, ${at(ra.at)}, ${ra.reason},
               'patient_declared', null, ${atFirst(-20)}
        where not exists (
          select 1 from tier2.patient_allergy
          where patient_id = ${patient.id} and practice_id = ${practiceId}
            and allergen_text = ${ra.text}
        )
      `);
      count("refuted allergies");

      const supps = [
        ...(X.supplement ? [{ ...X.supplement, to: null as string | null, status: "active" }] : []),
        { ...X.stoppedSupplement, status: "stopped" },
      ];
      for (const sp of supps) {
        await tx.execute(sql`
          insert into tier2.patient_supplement
            (id, patient_id, practice_id, free_text, dose, started_on, ended_on, status,
             source, recorded_by, recorded_at)
          select ${randomUUID()}, ${patient.id}, ${practiceId}, ${sp.text}, ${sp.dose},
                 ${sp.from}::date, ${sp.to}::date, ${sp.status}, 'patient_declared', null,
                 ${at(sp.recordedAt)}
          where not exists (
            select 1 from tier2.patient_supplement
            where patient_id = ${patient.id} and practice_id = ${practiceId}
              and free_text = ${sp.text}
          )
        `);
        count("extra supplements");
      }

      // Unconfirmed on purpose: it is what the "De la pacient" block reviews.
      const dc = X.declaration;
      await tx.execute(sql`
        insert into tier2.patient_history_item
          (id, patient_id, practice_id, category, item_code, icd10_code, description,
           status, source, recorded_by, recorded_at)
        select ${randomUUID()}, ${patient.id}, ${practiceId}, ${dc.category}, ${dc.itemCode ?? null},
               ${dc.icd10}, ${dc.description}, 'active', 'patient_declared', null, ${at(dc.at)}
        where not exists (
          select 1 from tier2.patient_history_item
          where patient_id = ${patient.id} and practice_id = ${practiceId}
            and description = ${dc.description}
        )
      `);
      count("patient declarations");
    }

    // --- consents: top up whatever is missing -------------------------------
    // The active-kind partial unique index means a re-run must not re-insert a
    // live consent; only a kind with no active row gets one.
    for (const kind of ["gdpr_contact", "gdpr_health_data", "audio_recording"] as const) {
      await tx.execute(sql`
        insert into tier2.consents
          (id, patient_id, practice_id, kind, granted_at, method, legal_basis,
           document_version, collected_by)
        select ${randomUUID()}, ${patient.id}, ${practiceId}, ${kind},
               ${atFirst(-15)}::timestamptz, 'in_office',
               ${kind === "gdpr_health_data" ? "art_9_2_a" : "art_6_1_a"}, 'v1.0', ${doctor.id}
        where not exists (
          select 1 from tier2.consents
          where patient_id = ${patient.id} and practice_id = ${practiceId}
            and kind = ${kind} and revoked_at is null
        )
      `);
    }
    count("consents checked");
  });

  console.log("Seeded:");
  for (const [k, v] of Object.entries(tally)) console.log(`  ${k}: ${v}`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
