import { createHash, randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext, type Tier2Tx } from "@/lib/db/session";

// Fills ONE patient's clinical record so every tab of /patients/[id] has real
// content: fișa medicală, analize, tratamente, istoric vizite, documente,
// consimțăminte.
//
// The story is one patient followed for 14 months, not four unrelated visits:
// a 42-year-old smoker with a family history of infarction presents with
// headaches and stage-2 hypertension, gets started on an ACE inhibitor, has
// dyslipidaemia found on the first lipid panel, a statin added, and blood
// pressure and LDL that come down visit by visit. The lab values, the doses
// and the diagnoses all move together — a record where the numbers contradict
// each other is worse for a demo than an empty one.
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

// --- the clinical story ----------------------------------------------------
// Each visit carries the note the physician confirmed, the vitals measured
// that day, the diagnoses coded, and the prescription written.
const VISITS = [
  {
    date: "2025-06-12T09:30:00+03:00",
    reason: "Cefalee occipitală recurentă, valori tensionale crescute la domiciliu",
    fields: {
      motiv_prezentare:
        "Pacient de 41 de ani, se prezintă pentru cefalee occipitală matinală, recurentă de aproximativ două luni. Automăsurători la domiciliu 160-170/95-100 mmHg. Fumător, aproximativ 15 țigări pe zi. Tatăl a suferit infarct miocardic la 58 de ani.",
      tensiune_arteriala: 168,
      diagnostic: "Hipertensiune arterială esențială, grad 2, risc adițional înalt",
      tratament:
        "Ramipril 5 mg, 1 comprimat dimineața. Regim hiposodat. Sevraj tabagic — recomandare fermă. Automăsurare TA de două ori pe zi, carnet de valori.",
      observatii:
        "Zgomote cardiace ritmice, fără sufluri. Fără edeme periferice. Se recomandă bilanț biologic complet și EKG. Reevaluare la 4 luni.",
    },
    icd10: ["I10", "Z72.0"],
    vitals: { sys: 168, dia: 98, hr: 84, weight: 94.5, height: 178, spo2: 97, temp: 36.6 },
    diagnoses: [
      { code: "I10", rank: "principal", certainty: "confirmed" },
      { code: "Z72.0", rank: "secondary", certainty: "confirmed" },
    ],
    rx: [
      { name: "Ramipril Sandoz 5 mg", dci: "Ramiprilum", dose: "5 mg", freq: "1 comprimat dimineața", days: 120 },
    ],
  },
  {
    date: "2025-10-09T11:00:00+03:00",
    reason: "Control la 4 luni — reevaluare tensiune arterială și profil lipidic",
    fields: {
      motiv_prezentare:
        "Control programat la 4 luni. Cefaleea a diminuat semnificativ. Aderență bună la tratament. Automăsurători 145-150/88-92 mmHg. A redus fumatul la 8 țigări pe zi.",
      tensiune_arteriala: 148,
      diagnostic: "Hipertensiune arterială esențială, grad 1 sub tratament; hiperlipidemie mixtă",
      tratament:
        "Ramipril 10 mg, 1 comprimat dimineața (doză crescută). Atorvastatină 20 mg, 1 comprimat seara. Continuă regimul hiposodat, se adaugă recomandări dietetice pentru dislipidemie.",
      observatii:
        "Profil lipidic din 05.10.2025: colesterol total 218 mg/dl, LDL 142 mg/dl, trigliceride 180 mg/dl. Funcție renală normală. Se inițiază statină. Reevaluare la 4 luni cu repetarea profilului lipidic.",
    },
    icd10: ["I10", "E78.5"],
    vitals: { sys: 148, dia: 90, hr: 78, weight: 92.8, height: 178, spo2: 98, temp: 36.5 },
    diagnoses: [
      { code: "I10", rank: "principal", certainty: "confirmed" },
      { code: "E78.5", rank: "secondary", certainty: "confirmed" },
    ],
    rx: [
      { name: "Tritace 10 mg", dci: "Ramiprilum", dose: "10 mg", freq: "1 comprimat dimineața", days: 120 },
      { name: "Sortis 20 mg", dci: "Atorvastatinum", dose: "20 mg", freq: "1 comprimat seara", days: 120 },
    ],
  },
  {
    date: "2026-02-19T10:15:00+02:00",
    reason: "Control periodic; episoade de palpitații",
    fields: {
      motiv_prezentare:
        "Control la 4 luni. Relatează două episoade de palpitații cu durată de câteva minute, autolimitate, fără sincopă sau durere toracică. Tensiune la domiciliu 135-140/85 mmHg. A oprit fumatul de 6 săptămâni.",
      tensiune_arteriala: 138,
      diagnostic: "Hipertensiune arterială esențială controlată; hiperlipidemie în ameliorare; palpitații",
      tratament:
        "Se continuă Tritace 10 mg dimineața și Sortis 20 mg seara. Aspenter 75 mg, 1 comprimat pe zi, după masa de prânz.",
      observatii:
        "EKG în ritm sinusal, 72 bătăi pe minut, fără modificări ischemice. S-a recomandat monitorizare Holter 24 de ore pentru documentarea palpitațiilor. LDL în scădere la 108 mg/dl. Felicitări pentru sevrajul tabagic.",
    },
    icd10: ["I10", "E78.5", "R00.2"],
    vitals: { sys: 138, dia: 86, hr: 72, weight: 91.0, height: 178, spo2: 98, temp: 36.7 },
    diagnoses: [
      { code: "I10", rank: "principal", certainty: "confirmed" },
      { code: "E78.5", rank: "secondary", certainty: "confirmed" },
      { code: "R00.2", rank: "secondary", certainty: "suspected" },
    ],
    rx: [
      { name: "Tritace 10 mg", dci: "Ramiprilum", dose: "10 mg", freq: "1 comprimat dimineața", days: 120 },
      { name: "Sortis 20 mg", dci: "Atorvastatinum", dose: "20 mg", freq: "1 comprimat seara", days: 120 },
      { name: "Aspenter 75 mg", dci: "Acidum acetylsalicylicum", dose: "75 mg", freq: "1 comprimat pe zi", days: 120 },
    ],
  },
  {
    date: "2026-07-08T09:00:00+03:00",
    reason: "Control semestrial — tensiune arterială controlată",
    fields: {
      motiv_prezentare:
        "Control programat. Asimptomatic. Automăsurători 125-130/80-82 mmHg, constant în ultimele trei luni. Nefumător de 6 luni. A slăbit 5 kilograme față de prima consultație.",
      tensiune_arteriala: 128,
      diagnostic: "Hipertensiune arterială esențială bine controlată sub tratament; dislipidemie controlată",
      tratament:
        "Se menține schema: Tritace 10 mg dimineața, Sortis 20 mg seara, Aspenter 75 mg pe zi. Fără modificări.",
      observatii:
        "Holter 24 de ore: ritm sinusal, fără aritmii semnificative, câteva extrasistole supraventriculare izolate. Profil lipidic din 04.07.2026: LDL 92 mg/dl — țintă atinsă. Obiectiv următor: menținerea greutății. Reevaluare la 6 luni.",
    },
    icd10: ["I10", "E78.5"],
    vitals: { sys: 128, dia: 82, hr: 68, weight: 89.4, height: 178, spo2: 99, temp: 36.5 },
    diagnoses: [
      { code: "I10", rank: "principal", certainty: "confirmed" },
      { code: "E78.5", rank: "secondary", certainty: "confirmed" },
    ],
    rx: [
      { name: "Tritace 10 mg", dci: "Ramiprilum", dose: "10 mg", freq: "1 comprimat dimineața", days: 180 },
      { name: "Sortis 20 mg", dci: "Atorvastatinum", dose: "20 mg", freq: "1 comprimat seara", days: 180 },
      { name: "Aspenter 75 mg", dci: "Acidum acetylsalicylicum", dose: "75 mg", freq: "1 comprimat pe zi", days: 180 },
    ],
  },
] as const;

// Lab panels, one per collection date. Values track the story: the first panel
// is what triggers the statin, the last is the target being met.
const LAB_PANELS = [
  {
    collected: "2025-06-14",
    lab: "Synevo România",
    doc: "Buletin analize Synevo 14.06.2025.pdf",
    results: [
      ["Colesterol total", "268", "mg/dL", "< 190"],
      ["LDL colesterol", "182", "mg/dL", "< 115"],
      ["HDL colesterol", "38", "mg/dL", "> 40"],
      ["Trigliceride", "220", "mg/dL", "< 150"],
      ["Glicemie à jeun", "102", "mg/dL", "70 - 99"],
      ["Creatinină serică", "0,95", "mg/dL", "0,70 - 1,20"],
      ["TGP (ALT)", "34", "U/L", "< 41"],
      ["TGO (AST)", "28", "U/L", "< 40"],
      ["Potasiu seric", "4,2", "mmol/L", "3,5 - 5,1"],
      ["Sodiu seric", "141", "mmol/L", "136 - 145"],
      ["Hemoglobină", "15,2", "g/dL", "13,0 - 17,0"],
      ["TSH", "2,1", "mUI/L", "0,27 - 4,20"],
    ],
  },
  {
    collected: "2025-10-05",
    lab: "Synevo România",
    doc: "Buletin analize Synevo 05.10.2025.pdf",
    results: [
      ["Colesterol total", "218", "mg/dL", "< 190"],
      ["LDL colesterol", "142", "mg/dL", "< 115"],
      ["HDL colesterol", "41", "mg/dL", "> 40"],
      ["Trigliceride", "180", "mg/dL", "< 150"],
      ["Glicemie à jeun", "98", "mg/dL", "70 - 99"],
      ["Creatinină serică", "0,92", "mg/dL", "0,70 - 1,20"],
    ],
  },
  {
    collected: "2026-02-15",
    lab: "MedLife",
    doc: "Buletin analize MedLife 15.02.2026.pdf",
    results: [
      ["Colesterol total", "186", "mg/dL", "< 190"],
      ["LDL colesterol", "108", "mg/dL", "< 115"],
      ["HDL colesterol", "44", "mg/dL", "> 40"],
      ["Trigliceride", "150", "mg/dL", "< 150"],
      ["TGP (ALT)", "31", "U/L", "< 41"],
      ["Creatinină serică", "0,98", "mg/dL", "0,70 - 1,20"],
      ["Potasiu seric", "4,3", "mmol/L", "3,5 - 5,1"],
    ],
  },
  {
    collected: "2026-07-04",
    lab: "MedLife",
    doc: "Buletin analize MedLife 04.07.2026.pdf",
    results: [
      ["Colesterol total", "168", "mg/dL", "< 190"],
      ["LDL colesterol", "92", "mg/dL", "< 115"],
      ["HDL colesterol", "47", "mg/dL", "> 40"],
      ["Trigliceride", "128", "mg/dL", "< 150"],
      ["Glicemie à jeun", "94", "mg/dL", "70 - 99"],
      ["Hemoglobină glicozilată (HbA1c)", "5,4", "%", "< 5,7"],
      ["Creatinină serică", "0,96", "mg/dL", "0,70 - 1,20"],
    ],
  },
] as const;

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
    await tx.execute(sql`
      update tier2.patients set
        sex = coalesce(sex, 'M'),
        citizenship = coalesce(citizenship, 'română'),
        id_doc_type = coalesce(id_doc_type, 'CI'),
        id_doc_number = coalesce(id_doc_number, 'RX 482915'),
        address_line = coalesce(address_line, 'Str. Aviator Popișteanu nr. 14, bl. 3, ap. 27'),
        address_city = coalesce(address_city, 'București'),
        address_county = coalesce(address_county, 'București'),
        address_postcode = coalesce(address_postcode, '012095')
      where id = ${patient.id}
    `);
    count("demographics enriched");

    // --- practice link ------------------------------------------------------
    await tx.execute(sql`
      insert into tier2.practice_patient
        (practice_id, patient_id, first_seen_at, last_seen_at, family_doctor, internal_code, status)
      values (${practiceId}, ${patient.id}, ${at(VISITS[0].date)},
              ${at(VISITS[VISITS.length - 1].date)}, 'Dr. Mihaela Georgescu', 'CDH-00341', 'active')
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
        values (${randomUUID()}, ${patient.id}, ${practiceId}, true, 'CASMB', 'salariat',
                '2025-01-01', ${at("2025-06-12T09:20:00+03:00")}, 'CNAS PIAS',
                ${doctor.id}, ${at("2025-06-12T09:20:00+03:00")})
      `);
      count("insurance");
    }

    // --- allergies ----------------------------------------------------------
    const allergies = [
      {
        text: "Penicilină",
        type: "medication",
        reaction: "Erupție cutanată maculo-papulară generalizată",
        severity: "moderate",
        onset: "2009-04-01",
        source: "physician",
        confirmed: true,
        notes: "Episod la administrarea de Ospen în 2009. Se evită beta-lactaminele.",
      },
      {
        text: "Polen de graminee",
        type: "environmental",
        reaction: "Rinoconjunctivită sezonieră",
        severity: "mild",
        onset: null,
        source: "patient_declared",
        confirmed: false,
        notes: "Declarat de pacient la chestionarul pre-consultație.",
      },
    ] as const;
    for (const a of allergies) {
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
                ${a.source}, ${doctor.id}, ${at("2025-06-12T09:35:00+03:00")},
                ${a.confirmed ? doctor.id : null}, ${a.confirmed ? at("2025-06-12T09:35:00+03:00") : null})
      `);
      count("allergies");
    }

    // --- history items ------------------------------------------------------
    const history = [
      {
        category: "family",
        description: "Tatăl — infarct miocardic acut la 58 de ani; mama — hipertensiune arterială",
        icd10: null,
        onset: null,
      },
      {
        category: "personal_pathological",
        description: "Hipertensiune arterială esențială, diagnosticată în iunie 2025",
        icd10: "I10",
        onset: "2025-06-12",
      },
      {
        category: "personal_pathological",
        description: "Hiperlipidemie mixtă, diagnosticată în octombrie 2025",
        icd10: "E78.5",
        onset: "2025-10-09",
      },
      {
        category: "surgical",
        description: "Apendicectomie clasică (2004)",
        icd10: null,
        onset: "2004-08-01",
      },
      {
        category: "risk_factor",
        description: "Tabagism 15 țigări pe zi din 2006; sevraj complet din ianuarie 2026",
        icd10: "Z72.0",
        onset: "2006-01-01",
      },
      {
        category: "immunisation",
        description: "Vaccinare antigripală sezonieră (octombrie 2025)",
        icd10: null,
        onset: "2025-10-20",
      },
    ] as const;
    for (const h of history) {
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
                ${doctor.id}, ${at("2025-06-12T09:40:00+03:00")},
                ${doctor.id}, ${at("2025-06-12T09:40:00+03:00")})
      `);
      count("history items");
    }

    // --- current medication list (cumulative, distinct from prescriptions) --
    const meds = [
      { name: "Tritace 10 mg", dci: "Ramiprilum", dose: "10 mg", freq: "1 dată pe zi, dimineața", from: "2025-10-09" },
      { name: "Sortis 20 mg", dci: "Atorvastatinum", dose: "20 mg", freq: "1 dată pe zi, seara", from: "2025-10-09" },
      { name: "Aspenter 75 mg", dci: "Acidum acetylsalicylicum", dose: "75 mg", freq: "1 dată pe zi", from: "2026-02-19" },
    ] as const;
    for (const m of meds) {
      const have = await rows<{ id: string }>(
        tx,
        sql`select id from tier2.patient_medication
            where patient_id = ${patient.id} and practice_id = ${practiceId}
              and free_text = ${m.name} and status = 'active' limit 1`,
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
    const supp = await rows<{ id: string }>(
      tx,
      sql`select id from tier2.patient_supplement where patient_id = ${patient.id}
          and practice_id = ${practiceId} and free_text = 'Omega 3 (ulei de pește) 1000 mg' limit 1`,
    );
    if (supp.length === 0) {
      await tx.execute(sql`
        insert into tier2.patient_supplement
          (id, patient_id, practice_id, free_text, dose, started_on, status, source,
           recorded_by, recorded_at)
        values (${randomUUID()}, ${patient.id}, ${practiceId},
                'Omega 3 (ulei de pește) 1000 mg', '1 capsulă pe zi', '2025-11-01'::date,
                'active', 'patient_declared', null, ${at("2026-02-19T10:05:00+02:00")})
      `);
      count("supplements");
    }

    // --- visits + notes + prescriptions -------------------------------------
    const noteIdByVisit: string[] = [];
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
    for (let p = 0; p < LAB_PANELS.length; p++) {
      const panel = LAB_PANELS[p];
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
    const issued = [
      {
        name: "Scrisoare medicală — cardiologie 08.07.2026.pdf",
        at: "2026-07-08T09:45:00+03:00",
        visit: 3,
      },
      {
        name: "Trimitere ecocardiografie 19.02.2026.pdf",
        at: "2026-02-19T10:50:00+02:00",
        visit: 2,
      },
      {
        name: "Recomandare monitorizare Holter 24h 19.02.2026.pdf",
        at: "2026-02-19T10:52:00+02:00",
        visit: 2,
      },
      {
        name: "Adeverință medicală pentru angajator 09.10.2025.pdf",
        at: "2025-10-09T11:40:00+03:00",
        visit: 1,
      },
    ] as const;
    const visitIds = await rows<{ id: string; started_at: string }>(
      tx,
      sql`select id, started_at from tier2.visits where patient_id = ${patient.id}
          and practice_id = ${practiceId} order by started_at`,
    );
    for (const d of issued) {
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
    const haveRef = await rows<{ id: string }>(
      tx,
      sql`select id from tier2.referral_letters where patient_id = ${patient.id} limit 1`,
    );
    if (haveRef.length === 0 && visitIds[2]) {
      await tx.execute(sql`
        insert into tier2.referral_letters
          (id, visit_id, note_id, practice_id, physician_id, patient_id, recipient,
           body, status, kind, is_cnas_form, diagnosis_codes, target_specialty_code,
           target_provider, question_asked, confirmed_by, confirmed_at, issued_at,
           delivered_via, created_at, updated_at)
        values (${randomUUID()}, ${visitIds[2].id}, ${noteIdByVisit[2]}, ${practiceId},
                ${doctor.id}, ${patient.id}, 'Laborator de explorări funcționale cardiovasculare',
                ${"Vă rog să efectuați ecocardiografie transtoracică la pacientul Alexandru Ciobanu, 42 de ani, cunoscut cu hipertensiune arterială esențială grad 2 sub tratament (Ramipril 10 mg, Atorvastatină 20 mg, Aspenter 75 mg). Se solicită evaluarea masei ventriculului stâng și a funcției diastolice, în contextul unei hipertensiuni cu evoluție de aproximativ 8 luni și al episoadelor recente de palpitații. EKG în ritm sinusal, fără modificări ischemice. Vă mulțumesc."},
                'issued', 'paraclinical', false,
                ARRAY['I10','R00.2']::text[], null,
                'Laborator explorări funcționale', 'Masă VS și funcție diastolică?',
                ${doctor.id}, ${at("2026-02-19T10:50:00+02:00")}::timestamptz,
                ${at("2026-02-19T10:50:00+02:00")}::timestamptz, 'printed',
                ${at("2026-02-19T10:50:00+02:00")}::timestamptz,
                ${at("2026-02-19T10:50:00+02:00")}::timestamptz)
      `);
      count("referral letters");
    }

    // --- a medical certificate ---------------------------------------------
    const haveCert = await rows<{ id: string }>(
      tx,
      sql`select id from tier2.medical_certificate where patient_id = ${patient.id} limit 1`,
    );
    if (haveCert.length === 0 && visitIds[1]) {
      await tx.execute(sql`
        insert into tier2.medical_certificate
          (id, visit_id, patient_id, practice_id, physician_id, kind, series, number,
           icd10_code, free_text, status, confirmed_by, confirmed_at, issued_at,
           created_at, updated_at)
        values (${randomUUID()}, ${visitIds[1].id}, ${patient.id}, ${practiceId},
                ${doctor.id}, 'attestation', 'CDH', '2025-0412', 'I10',
                ${"Pacientul se află în evidența cabinetului cu hipertensiune arterială esențială, sub tratament, cu valori tensionale în curs de control. Nu prezintă contraindicații pentru activitatea de birou."},
                'issued', ${doctor.id}, ${at("2025-10-09T11:40:00+03:00")}::timestamptz,
                ${at("2025-10-09T11:40:00+03:00")}::timestamptz,
                ${at("2025-10-09T11:40:00+03:00")}::timestamptz,
                ${at("2025-10-09T11:40:00+03:00")}::timestamptz)
      `);
      count("medical certificates");
    }

    // --- visit summary for the latest visit (portal-facing) ------------------
    if (visitIds[3] && noteIdByVisit[3]) {
      await tx.execute(sql`
        insert into tier2.visit_summaries
          (id, visit_id, note_id, practice_id, physician_id, patient_id, summary,
           sent_at, created_at, updated_at)
        values (${randomUUID()}, ${visitIds[3].id}, ${noteIdByVisit[3]}, ${practiceId},
                ${doctor.id}, ${patient.id},
                ${"La consultația din 8 iulie 2026, tensiunea arterială măsurată a fost 128 cu 82. Valorile de acasă din ultimele trei luni se mențin în jur de 125-130 cu 80. Analizele din 4 iulie arată colesterolul LDL la 92, sub ținta recomandată de medic. Tratamentul rămâne neschimbat: Tritace 10 mg dimineața, Sortis 20 mg seara și Aspenter 75 mg pe zi. Următorul control este programat peste 6 luni."},
                ${at("2026-07-08T10:00:00+03:00")}::timestamptz,
                ${at("2026-07-08T10:00:00+03:00")}::timestamptz,
                ${at("2026-07-08T10:00:00+03:00")}::timestamptz)
        on conflict (visit_id) do nothing
      `);
      count("visit summaries");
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
               ${at("2025-06-12T09:15:00+03:00")}::timestamptz, 'in_office',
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
