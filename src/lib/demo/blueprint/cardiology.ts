import { EXTRAS, type Extras } from "@/lib/demo/blueprint/legacy/extras";
import { PROFILES, type Profile } from "@/lib/demo/blueprint/legacy/profiles";
import type { AuthoredProfile, AuthoredVisit } from "@/lib/demo/blueprint/types";

// The owner's 10 cardiology patients (Dr. Andrei Pop).
//
//   c01–c06  the 6 detailed stories of scripts/patient-record-profiles.ts
//            (+ patient-record-extras.ts), renamed and converted below;
//   c07–c10  new: the two scribe patients (c07 hypertension follow-up, c08
//            palpitations — scripts/demo/consultations/01-…, 02-…), an aortic
//            stenosis under surveillance and a familial hypercholesterolaemia.
//
// Dates are authored as of AUTHORED_MONDAY (2026-10-05); see dates.ts.

// ---------------------------------------------------------------------------
// c01–c06: the legacy stories
// ---------------------------------------------------------------------------

type Legacy = {
  key: string;
  source: string;
  firstName: string;
  familyName: string;
  dob: string;
  cnas: AuthoredProfile["cnas"];
  riskFactors: string[];
};

// New fictional names (the source stories are fictional too; these keep the
// demo distinct from the founder's "Cabinet Dr. House" mock data).
const LEGACY: Legacy[] = [
  { key: "c01", source: "Alexandru Ciobanu", firstName: "Vlad", familyName: "Munteanu", dob: "1983-11-14", cnas: "insured", riskFactors: ["hta", "dislipidemie", "fumat", "istoric_familial"] },
  { key: "c02", source: "Elena Rusu", firstName: "Doina", familyName: "Lupu", dob: "1966-01-20", cnas: "insured", riskFactors: ["hta", "istoric_familial"] },
  { key: "c03", source: "Ioana Neagu", firstName: "Corina", familyName: "Ene", dob: "1979-03-22", cnas: "insured", riskFactors: [] },
  { key: "c04", source: "Mihai Enache", firstName: "Petru", familyName: "Moldovan", dob: "1967-04-11", cnas: "insured", riskFactors: ["diabet", "dislipidemie", "istoric_familial"] },
  { key: "c05", source: "Cristian Barbu", firstName: "Lucian", familyName: "Dragomir", dob: "1975-09-08", cnas: "insured", riskFactors: ["hta", "obezitate"] },
  { key: "c06", source: "Ana Constantin", firstName: "Viorica", familyName: "Toma", dob: "1968-04-30", cnas: "insured", riskFactors: ["hta", "dislipidemie"] },
];

/** "2025-06-12T09:30:00+03:00" → "2025-06-12T09:30" (wall clock). */
const wall = (d: string) => d.slice(0, 16);

/** "Reevaluare la 4 luni" → 120 days; default 120. */
function controlDays(text: string): number {
  const m = text.match(/(?:Reevaluare|Control|control)[^.]*?la (\d+) (luni|săptămâni|zile)/);
  if (!m) return 120;
  const n = Number(m[1]);
  return m[2] === "luni" ? n * 30 : m[2] === "săptămâni" ? n * 7 : n;
}

function convertVisit(v: Profile["visits"][number]): AuthoredVisit {
  const f = v.fields;
  const af = /EKG[^.]*fibrilație atrială/i.test(f.observatii);
  return {
    date: wall(v.date),
    reason: v.reason,
    note: {
      motiv: f.motiv_prezentare,
      plan: `${f.tratament}\n${f.observatii}`,
      ritm: af ? "fibrilatie_atriala" : "sinusal",
    },
    vitals: v.vitals,
    diagnoses: v.diagnoses,
    rx: v.rx,
    rxKind: "compensated",
    controlInDays: controlDays(`${f.observatii} ${f.tratament}`),
  };
}

function convertLegacy(l: Legacy): AuthoredProfile {
  const P = PROFILES[l.source];
  const X: Extras = EXTRAS[l.source];
  const rename = (s: string) => s.replaceAll(l.source, `${l.firstName} ${l.familyName}`);

  const stoppedByName = new Map(X.stoppedMeds.map((m) => [m.name, m]));
  const meds: AuthoredProfile["meds"] = [
    ...P.meds.map((m) => ({
      ...m,
      cim: X.medCims[m.name],
      to: stoppedByName.get(m.name)?.to,
    })),
    // A stopped course the current list no longer carries: a row of its own.
    ...X.stoppedMeds
      .filter((m) => !P.meds.some((p) => p.name === m.name))
      .map((m) => ({ name: m.name, dci: m.dci, dose: m.dose, freq: m.freq, from: m.from, to: m.to, cim: m.cim, external: m.external })),
    ...X.activeMeds.map((m) => ({ ...m })),
  ];

  const history: AuthoredProfile["history"] = [
    ...P.history.map((h) => {
      const code = X.historyCodes.find((c) => h.description.includes(c.match));
      return { ...h, description: rename(h.description), itemCode: code?.itemCode, originVisit: code?.originVisit };
    }),
    {
      category: X.resolvedHistory.category,
      description: X.resolvedHistory.description,
      icd10: X.resolvedHistory.icd10,
      onset: X.resolvedHistory.onset,
      resolved: X.resolvedHistory.resolved,
      itemCode: X.resolvedHistory.itemCode,
      originVisit: X.resolvedHistory.originVisit,
    },
    {
      category: X.declaration.category,
      description: X.declaration.description,
      icd10: X.declaration.icd10,
      onset: null,
      itemCode: X.declaration.itemCode,
      declaredAt: wall(X.declaration.at),
    },
  ];

  const supplements: AuthoredProfile["supplements"] = [
    ...(P.supplement ? [{ ...P.supplement, recordedAt: wall(P.supplement.recordedAt) }] : []),
    ...(X.supplement ? [{ ...X.supplement, recordedAt: wall(X.supplement.recordedAt) }] : []),
    { ...X.stoppedSupplement, recordedAt: wall(X.stoppedSupplement.recordedAt) },
  ];

  const ra = X.refutedAllergy;
  return {
    key: l.key,
    physician: "owner",
    firstName: l.firstName,
    familyName: l.familyName,
    sex: P.demographics.sex,
    dob: l.dob,
    cnas: l.cnas,
    idDoc: P.demographics.idDoc,
    address: P.demographics.address,
    city: P.demographics.city,
    county: P.demographics.county,
    postcode: P.demographics.postcode,
    familyDoctor: P.familyDoctor,
    internalCode: P.internalCode.replace("CDH", "CAP"),
    riskFactors: l.riskFactors,
    insurance: {
      ...P.insurance,
      validTo: X.insurance.validTo,
      exemption: X.insurance.exemption,
    },
    pastInsurance: { ...X.pastInsurance, verifiedAt: wall(X.pastInsurance.verifiedAt) },
    allergies: P.allergies.map((a) => {
      const code = X.allergyCodes.find((c) => a.text.includes(c.match));
      return { ...a, code: code?.code, atc: code?.atc, reactionCode: code?.reaction };
    }),
    refutedAllergy: {
      text: ra.text,
      type: ra.type,
      code: ra.code,
      atc: ra.atc,
      reaction: ra.reaction,
      reactionCode: ra.reactionCode,
      severity: ra.severity,
      onset: ra.onset,
      notes: ra.notes,
      reason: ra.reason,
      at: wall(ra.at),
    },
    history,
    meds,
    supplements,
    visits: P.visits.map(convertVisit),
    labs: P.labs,
    issued: P.issued.map((d) => ({ ...d, at: wall(d.at) })),
    referral: P.referral
      ? {
          ...P.referral,
          kind: "paraclinical",
          body: rename(P.referral.body),
          at: wall(P.referral.at),
        }
      : undefined,
    certificate: P.certificate
      ? { ...P.certificate, kind: P.certificate.kind === "disability_file" ? "attestation" : (P.certificate.kind ?? "attestation"), at: wall(P.certificate.at) }
      : undefined,
    summary: { text: rename(P.summary.text), at: wall(P.summary.at) },
  };
}

// ---------------------------------------------------------------------------
// c07–c10: new stories
// ---------------------------------------------------------------------------

const LIPIDS = { ct: "< 190", ldl: "< 115", hdl: "> 45", tg: "< 150" };

const NEW: AuthoredProfile[] = [
  // ---------------------------------------------------------------------------
  // c07 · SCRIBE (01-cardiologie-hta.md). 63-year-old retired teacher,
  // hypertensive for 8 years. Switched to a perindopril/amlodipine fixed
  // combination in July; home readings are still 145-155/90. Today: the
  // dose goes up and indapamide is added (the recorded consultation).
  {
    key: "c07",
    physician: "owner",
    firstName: "Mariana",
    familyName: "Dumitrescu",
    sex: "F",
    dob: "1963-02-17",
    cnas: "insured",
    idDoc: "CJ 418273",
    address: "Str. Republicii nr. 22, ap. 5",
    city: "Cluj-Napoca",
    county: "Cluj",
    postcode: "400015",
    familyDoctor: "Dr. Ioana Marin",
    internalCode: "CAP-00702",
    riskFactors: ["hta", "dislipidemie", "obezitate"],
    insurance: { house: "CJ", category: "pensionar", validFrom: "2026-01-01", validTo: "2026-12-31", exemption: "pensionar cu venituri sub plafon" },
    allergies: [
      {
        text: "Metamizol (Algocalmin)",
        type: "medication",
        code: "alg.metamizol",
        reaction: "Erupție urticariană, edem palpebral",
        severity: "moderate",
        onset: "2011-05-01",
        source: "physician",
        confirmed: true,
        notes: "Reacție la o injecție cu Algocalmin în 2011, la camera de gardă.",
      },
    ],
    history: [
      { category: "family", description: "Mama — hipertensiune arterială, accident vascular cerebral la 78 de ani", icd10: null, onset: null },
      { category: "personal_pathological", description: "Hipertensiune arterială esențială din 2018", icd10: "I10", onset: "2018-03-01", itemCode: "cond.htn" },
      { category: "personal_pathological", description: "Dislipidemie mixtă, sub statină din 2022", icd10: "E78.2", onset: "2022-04-01", itemCode: "cond.dislipidemie" },
      { category: "personal_pathological", description: "Gonartroză bilaterală", icd10: "M17.9", onset: "2020-09-01" },
      { category: "surgical", description: "Histerectomie totală pentru fibrom uterin (2009)", icd10: null, onset: "2009-11-01" },
      { category: "risk_factor", description: "Supraponderală, sedentară; nefumătoare", icd10: null, onset: null, itemCode: "rf.sedentarism" },
      { category: "immunisation", description: "Vaccinare antigripală anuală, ultima în octombrie 2025", icd10: null, onset: "2025-10-14", itemCode: "vac.gripal" },
    ],
    meds: [
      { name: "Prestance 5 mg/5 mg", dci: "Perindoprilum + Amlodipinum", dose: "5 mg/5 mg", freq: "1 comprimat dimineața", from: "2026-07-13" },
      { name: "Atoris 20 mg", dci: "Atorvastatinum", dose: "20 mg", freq: "1 comprimat seara", from: "2022-04-11" },
      { name: "Prestarium 5 mg", dci: "Perindoprilum", dose: "5 mg", freq: "1 comprimat dimineața", from: "2018-03-20", to: "2026-07-13" },
    ],
    supplements: [
      { text: "Glucozamină + condroitină", dose: "1 comprimat pe zi", from: "2025-02-01", recordedAt: "2026-07-13T09:10" },
    ],
    visits: [
      {
        date: "2026-01-19T10:00",
        reason: "Control anual hipertensiune arterială",
        note: {
          motiv: "Control anual. Asimptomatică. Automăsurători la domiciliu 135-140/85 mmHg sub Prestarium 5 mg. Aderență bună la tratament.",
          istoric: "HTA esențială din 2018, dislipidemie mixtă sub statină din 2022. Fără evenimente cardiovasculare.",
          examen: "Zgomote cardiace ritmice, fără sufluri. Pulsuri periferice prezente bilateral. Fără edeme.",
          plan: "Se continuă Prestarium 5 mg dimineața și Atoris 20 mg seara. Regim hiposodat, mers zilnic 30 de minute. Profil lipidic și creatinină la 6 luni.",
        },
        vitals: { sys: 138, dia: 84, hr: 72, weight: 78.5, height: 162, spo2: 98, temp: 36.5 },
        diagnoses: [
          { code: "I10", rank: "principal", certainty: "confirmed" },
          { code: "E78.2", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [
          { name: "Prestarium 5 mg", dci: "Perindoprilum", dose: "5 mg", freq: "1 comprimat dimineața", days: 90 },
          { name: "Atoris 20 mg", dci: "Atorvastatinum", dose: "20 mg", freq: "1 comprimat seara", days: 90 },
        ],
        controlInDays: 180,
      },
      {
        date: "2026-07-13T09:00",
        reason: "Valori tensionale crescute la domiciliu, cefalee occipitală",
        note: {
          motiv: "Relatează de aproximativ două luni valori tensionale de 150-160/90-95 mmHg la domiciliu, cu cefalee occipitală matinală. Fără durere toracică, fără dispnee.",
          istoric: "HTA esențială din 2018, controlată până în primăvară sub Prestarium 5 mg.",
          examen: "Zgomote cardiace ritmice, fără sufluri. Fără edeme. EKG: ritm sinusal 76/min, ax normal, criterii de hipertrofie VS la limită.",
          plan: "Se înlocuiește Prestarium 5 mg cu Prestance 5 mg/5 mg (perindopril + amlodipină) dimineața. Se continuă Atoris 20 mg. Automăsurare TA de două ori pe zi, jurnal de valori. Analize: creatinină, potasiu, profil lipidic. Control la 3 luni.",
          alarma: false,
        },
        vitals: { sys: 156, dia: 94, hr: 76, weight: 79.2, height: 162, spo2: 98, temp: 36.6 },
        diagnoses: [
          { code: "I10", rank: "principal", certainty: "confirmed" },
          { code: "E78.2", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [
          { name: "Prestance 5 mg/5 mg", dci: "Perindoprilum + Amlodipinum", dose: "5 mg/5 mg", freq: "1 comprimat dimineața", days: 90 },
          { name: "Atoris 20 mg", dci: "Atorvastatinum", dose: "20 mg", freq: "1 comprimat seara", days: 90 },
        ],
        controlInDays: 90,
      },
    ],
    labs: [
      {
        collected: "2026-07-16",
        lab: "Synevo România",
        doc: "Buletin analize Synevo 16.07.2026.pdf",
        results: [
          ["Creatinină serică", "0,86", "mg/dL", "0,50 - 0,90"],
          ["Potasiu seric", "4,4", "mmol/L", "3,5 - 5,1"],
          ["Sodiu seric", "140", "mmol/L", "136 - 145"],
          ["Colesterol total", "196", "mg/dL", LIPIDS.ct],
          ["LDL colesterol", "112", "mg/dL", LIPIDS.ldl],
          ["HDL colesterol", "52", "mg/dL", LIPIDS.hdl],
          ["Trigliceride", "162", "mg/dL", LIPIDS.tg],
          ["Glicemie à jeun", "104", "mg/dL", "70 - 99"],
          ["Acid uric", "5,9", "mg/dL", "2,4 - 5,7"],
        ],
      },
    ],
    issued: [{ name: "Scrisoare medicală — cardiologie 13.07.2026.pdf", at: "2026-07-13T09:40", visit: 1 }],
    referral: {
      visit: 1,
      kind: "medical_letter",
      recipient: "Dr. Ioana Marin, medic de familie",
      body: "Stimată colegă, pacienta Mariana Dumitrescu, 63 de ani, cunoscută cu hipertensiune arterială esențială din 2018 și dislipidemie mixtă, s-a prezentat pentru valori tensionale de 150-160/90-95 mmHg la domiciliu. TA la cabinet 156/94 mmHg, EKG ritm sinusal cu criterii de HVS la limită. Am înlocuit Prestarium 5 mg cu Prestance 5 mg/5 mg dimineața; se continuă Atoris 20 mg seara. Vă rog să urmăriți funcția renală și potasiul. Revine la control peste 3 luni. Cu stimă.",
      codes: ["I10", "E78.2"],
      provider: "Cabinet medicină de familie",
      question: "Monitorizare funcție renală și potasiu sub noul tratament.",
      at: "2026-07-13T09:40",
    },
    summary: {
      text: "La consultația din 13 iulie 2026 tensiunea a fost 156 cu 94. Am schimbat tratamentul: Prestance 5 mg/5 mg dimineața în loc de Prestarium. Atoris 20 mg seara rămâne. Vă rog să notați tensiunea de două ori pe zi și să faceți analizele recomandate. Controlul este peste 3 luni.",
      at: "2026-07-13T10:00",
    },
  },

  // ---------------------------------------------------------------------------
  // c08 · SCRIBE (02-cardiologie-palpitatii.md). 36-year-old freelance graphic
  // designer (no CNAS contributions → odd CNP, "neasigurată"). Seen once
  // last year for atypical chest pain, normal echo. Now palpitations for two
  // months; today: ECG with isolated supraventricular extrasystoles, Holter.
  {
    key: "c08",
    physician: "owner",
    firstName: "Andreea",
    familyName: "Mocanu",
    sex: "F",
    dob: "1990-06-03",
    cnas: "uninsured",
    idDoc: "CJ 902516",
    address: "Str. Observatorului nr. 89, bl. C, ap. 14",
    city: "Cluj-Napoca",
    county: "Cluj",
    postcode: "400363",
    familyDoctor: "Dr. Ioana Marin",
    internalCode: "CAP-00718",
    riskFactors: [],
    insurance: { house: "CJ", category: "persoană fără venituri (neasigurată)", validFrom: "2026-01-01" },
    allergies: [
      {
        text: "Polen de ambrozie",
        type: "environmental",
        code: "alg.polen",
        reaction: "Rinită alergică sezonieră (august-septembrie)",
        severity: "mild",
        onset: null,
        source: "patient_declared",
        confirmed: false,
        notes: "Declarată de pacientă în chestionarul pre-consultație.",
      },
    ],
    history: [
      { category: "family", description: "Tatăl — fibrilație atrială diagnosticată la 62 de ani", icd10: null, onset: null },
      { category: "personal_pathological", description: "Migrenă fără aură din adolescență", icd10: "G43.9", onset: "2005-01-01" },
      { category: "personal_physiological", description: "G1P1, naștere naturală în 2021", icd10: null, onset: "2021-04-01" },
      { category: "risk_factor", description: "Consum de cafea 4-5 pe zi, somn insuficient (lucrează noaptea)", icd10: null, onset: null },
    ],
    meds: [{ name: "Euthyrox 25 mcg", dci: "Levothyroxinum", dose: "25 mcg", freq: "1 comprimat dimineața, pe nemâncate", from: "2024-02-01", external: true }],
    supplements: [{ text: "Magneziu 375 mg", dose: "1 comprimat seara", from: "2026-08-15", recordedAt: "2026-09-28T19:30" }],
    visits: [
      {
        date: "2025-09-23T11:00",
        reason: "Durere toracică atipică, înțepătoare, de câteva zile",
        note: {
          motiv: "Pacientă de 35 de ani, durere toracică înțepătoare submamar stâng, de câteva secunde, în repaus, fără legătură cu efortul, apărută într-o perioadă de stres la serviciu.",
          istoric: "Fără antecedente cardiovasculare personale. Tatăl cu fibrilație atrială.",
          examen: "Zgomote cardiace ritmice, fără sufluri. Durere reprodusă la palparea joncțiunii condro-costale. EKG normal. Ecocardiografie: VS cu funcție normală, FE 62%, valve fără modificări.",
          plan: "Durere de tip parietal, fără argumente pentru cauză cardiacă. Antiinflamator local, reducerea cafelei, somn regulat. Revine la nevoie.",
        },
        vitals: { sys: 118, dia: 74, hr: 78, weight: 61, height: 168, spo2: 99, temp: 36.6 },
        diagnoses: [{ code: "R07.4", rank: "principal", certainty: "confirmed" }],
        rx: [],
        rxKind: "simple",
        controlInDays: 365,
      },
    ],
    labs: [
      {
        collected: "2026-09-22",
        lab: "Regina Maria",
        doc: "Buletin analize Regina Maria 22.09.2026.pdf",
        results: [
          ["TSH", "1,8", "mUI/L", "0,27 - 4,20"],
          ["FT4", "15,2", "pmol/L", "12,0 - 22,0"],
          ["Hemoglobină", "13,1", "g/dL", "12,0 - 15,5"],
          ["Feritină", "38", "ng/mL", "15 - 150"],
          ["Potasiu seric", "4,1", "mmol/L", "3,5 - 5,1"],
          ["Magneziu seric", "2,0", "mg/dL", "1,6 - 2,6"],
          ["Glicemie à jeun", "86", "mg/dL", "70 - 99"],
        ],
      },
    ],
    issued: [{ name: "Ecocardiografie transtoracică 23.09.2025.pdf", at: "2025-09-23T11:35", visit: 0, kind: "imaging" }],
    summary: {
      text: "La consultația din 23 septembrie 2025 inima a arătat normal la EKG și la ecografie. Durerea este de la peretele toracic, nu de la inimă. Reduceți cafeaua și dormiți regulat. Reveniți dacă apar simptome noi.",
      at: "2025-09-23T11:45",
    },
  },

  // ---------------------------------------------------------------------------
  // c09 · 76-year-old retired engineer with moderate aortic stenosis followed
  // by echo every 6 months, hypertension, dyslipidaemia. Stable gradient,
  // asymptomatic; told which symptoms mean "come back now".
  {
    key: "c09",
    physician: "owner",
    firstName: "Nicolae",
    familyName: "Vasile",
    sex: "M",
    dob: "1950-08-09",
    cnas: "insured",
    idDoc: "CJ 210984",
    address: "Calea Dorobanților nr. 41, ap. 9",
    city: "Cluj-Napoca",
    county: "Cluj",
    postcode: "400117",
    familyDoctor: "Dr. Radu Bodea",
    internalCode: "CAP-00655",
    riskFactors: ["hta", "dislipidemie"],
    insurance: { house: "CJ", category: "pensionar", validFrom: "2026-01-01", validTo: "2026-12-31" },
    allergies: [],
    history: [
      { category: "personal_pathological", description: "Stenoză aortică degenerativă moderată, diagnosticată în 2023", icd10: "I35.0", onset: "2023-05-10", originVisit: 0 },
      { category: "personal_pathological", description: "Hipertensiune arterială esențială din 2005", icd10: "I10", onset: "2005-01-01", itemCode: "cond.htn" },
      { category: "personal_pathological", description: "Hiperplazie benignă de prostată", icd10: "N40", onset: "2016-01-01" },
      { category: "surgical", description: "Cura chirurgicală a herniei inghinale drepte (2012)", icd10: null, onset: "2012-03-01" },
      { category: "risk_factor", description: "Fost fumător (30 pachete-an), a renunțat în 2000", icd10: null, onset: null, itemCode: "rf.fumat_fost" },
      { category: "immunisation", description: "Vaccin pneumococic conjugat (2024); antigripal anual", icd10: null, onset: "2024-10-01", itemCode: "vac.pneumococic" },
    ],
    meds: [
      { name: "Tritace 5 mg", dci: "Ramiprilum", dose: "5 mg", freq: "1 comprimat dimineața", from: "2023-05-10" },
      { name: "Sortis 20 mg", dci: "Atorvastatinum", dose: "20 mg", freq: "1 comprimat seara", from: "2023-05-10" },
      { name: "Omnic 0,4 mg", dci: "Tamsulosinum", dose: "0,4 mg", freq: "1 capsulă seara", from: "2016-02-01", external: true },
    ],
    supplements: [],
    visits: [
      {
        date: "2026-03-24T10:30",
        reason: "Control semestrial stenoză aortică",
        note: {
          motiv: "Control semestrial. Asimptomatic: fără angină, sincopă sau dispnee la efort. Merge zilnic 3 km.",
          istoric: "Stenoză aortică degenerativă moderată din 2023; HTA esențială.",
          examen: "Suflu sistolic ejecțional 3/6 în focarul aortic, iradiat pe carotide; A2 prezent. Ecocardiografie: arie valvă aortică 1,2 cm², gradient mediu 28 mmHg, Vmax 3,4 m/s, FE 60%.",
          plan: "Stenoză aortică moderată stabilă. Se continuă Tritace 5 mg și Sortis 20 mg. Evitarea efortului fizic intens. Se prezintă imediat la apariția durerii toracice, a amețelii la efort sau a sincopei. Ecocardiografie de control la 6 luni.",
        },
        vitals: { sys: 136, dia: 78, hr: 66, weight: 81, height: 176, spo2: 97, temp: 36.4 },
        diagnoses: [
          { code: "I35.0", rank: "principal", certainty: "confirmed" },
          { code: "I10", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [
          { name: "Tritace 5 mg", dci: "Ramiprilum", dose: "5 mg", freq: "1 comprimat dimineața", days: 180 },
          { name: "Sortis 20 mg", dci: "Atorvastatinum", dose: "20 mg", freq: "1 comprimat seara", days: 180 },
        ],
        controlInDays: 180,
      },
      {
        date: "2026-09-15T10:00",
        reason: "Control semestrial cu ecocardiografie",
        note: {
          motiv: "Control la 6 luni. Relatează oboseală ușoară la urcatul a două etaje, fără durere toracică sau sincopă.",
          istoric: "Stenoză aortică moderată, stabilă la controlul din martie.",
          examen: "Suflu sistolic ejecțional 3/6 aortic, nemodificat. Ecocardiografie: arie valvă aortică 1,1 cm², gradient mediu 31 mmHg, Vmax 3,5 m/s, FE 58%.",
          plan: "Progresie lentă, încă în stadiul moderat. Se menține tratamentul. Test de efort cardiopulmonar pentru a obiectiva toleranța la efort. Ecocardiografie de control la 6 luni sau mai devreme la simptome.",
        },
        vitals: { sys: 132, dia: 76, hr: 68, weight: 80.2, height: 176, spo2: 97, temp: 36.5 },
        diagnoses: [
          { code: "I35.0", rank: "principal", certainty: "confirmed" },
          { code: "I10", rank: "secondary", certainty: "confirmed" },
          { code: "E78.5", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [
          { name: "Tritace 5 mg", dci: "Ramiprilum", dose: "5 mg", freq: "1 comprimat dimineața", days: 180 },
          { name: "Sortis 20 mg", dci: "Atorvastatinum", dose: "20 mg", freq: "1 comprimat seara", days: 180 },
        ],
        controlInDays: 180,
      },
    ],
    labs: [
      {
        collected: "2026-09-10",
        lab: "MedLife",
        doc: "Buletin analize MedLife 10.09.2026.pdf",
        results: [
          ["NT-proBNP", "310", "pg/mL", "< 450"],
          ["Creatinină serică", "1,12", "mg/dL", "0,70 - 1,20"],
          ["Potasiu seric", "4,6", "mmol/L", "3,5 - 5,1"],
          ["LDL colesterol", "84", "mg/dL", "< 100"],
          ["Hemoglobină", "13,9", "g/dL", "13,0 - 17,0"],
          ["PSA total", "2,8", "ng/mL", "< 4,0"],
        ],
      },
    ],
    issued: [
      { name: "Buletin ecocardiografie 15.09.2026.pdf", at: "2026-09-15T10:35", visit: 1, kind: "imaging" },
      { name: "Recomandare test de efort cardiopulmonar 15.09.2026.pdf", at: "2026-09-15T10:40", visit: 1 },
    ],
    referral: {
      visit: 1,
      kind: "paraclinical",
      recipient: "Laborator de explorări funcționale cardiovasculare",
      body: "Vă rog să efectuați test de efort cardiopulmonar la pacientul Nicolae Vasile, 76 de ani, cu stenoză aortică degenerativă moderată (AVA 1,1 cm², gradient mediu 31 mmHg, FE 58%), care relatează oboseală la efort moderat. Se urmărește obiectivarea toleranței la efort și a răspunsului tensional. Vă mulțumesc.",
      codes: ["I35.0"],
      provider: "Laborator explorări funcționale",
      question: "Toleranța la efort este redusă obiectiv?",
      at: "2026-09-15T10:40",
    },
    summary: {
      text: "La controlul din 15 septembrie 2026 ecografia arată o îngustare moderată a valvei aortice, cu o mică progresie față de martie. Tratamentul rămâne același. Vă rog să faceți testul de efort recomandat și să veniți imediat dacă apar durere în piept, amețeală la efort sau leșin.",
      at: "2026-09-15T10:50",
    },
  },

  // ---------------------------------------------------------------------------
  // c10 · 44-year-old pharmacist with familial hypercholesterolaemia (LDL 238
  // at diagnosis, father with MI at 49). High-intensity statin, then
  // ezetimibe added; LDL now 96, still above her target of 70.
  {
    key: "c10",
    physician: "owner",
    firstName: "Raluca",
    familyName: "Sârbu",
    sex: "F",
    dob: "1982-12-01",
    cnas: "insured",
    idDoc: "CJ 557031",
    address: "Str. Fabricii de Zahăr nr. 7, ap. 31",
    city: "Cluj-Napoca",
    county: "Cluj",
    postcode: "400620",
    familyDoctor: "Dr. Ioana Marin",
    internalCode: "CAP-00731",
    riskFactors: ["dislipidemie", "istoric_familial"],
    insurance: { house: "CJ", category: "salariat", validFrom: "2026-01-01", validTo: "2026-12-31" },
    allergies: [
      {
        text: "Căpșuni",
        type: "food",
        reaction: "Urticarie localizată",
        severity: "mild",
        onset: null,
        source: "patient_declared",
        confirmed: true,
        notes: "Din copilărie.",
      },
    ],
    history: [
      { category: "family", description: "Tatăl — infarct miocardic la 49 de ani; fratele — LDL 210 mg/dL netratat", icd10: null, onset: null, itemCode: "fam.infarct_precoce" },
      { category: "personal_pathological", description: "Hipercolesterolemie familială (scor Dutch Lipid Clinic 8 — probabilă)", icd10: "E78.0", onset: "2026-02-03", originVisit: 0 },
      { category: "personal_physiological", description: "G2P2; contracepție cu sterilet", icd10: null, onset: null },
    ],
    meds: [
      { name: "Crestor 20 mg", dci: "Rosuvastatinum", dose: "20 mg", freq: "1 comprimat seara", from: "2026-02-03" },
      { name: "Ezetrol 10 mg", dci: "Ezetimibum", dose: "10 mg", freq: "1 comprimat pe zi", from: "2026-05-12" },
    ],
    supplements: [{ text: "Vitamina D3 2000 UI", dose: "1 capsulă pe zi", from: "2025-11-01", recordedAt: "2026-02-03T11:10" }],
    visits: [
      {
        date: "2026-02-03T11:00",
        reason: "Colesterol foarte crescut la analizele de rutină",
        note: {
          motiv: "Trimisă de medicul de familie pentru LDL 238 mg/dL la analizele de rutină. Asimptomatică cardiovascular.",
          istoric: "Tatăl cu infarct miocardic la 49 de ani; fratele cu LDL 210 mg/dL.",
          examen: "Zgomote cardiace ritmice, fără sufluri. Xantelasmă discretă la pleoapa stângă. Fără xantoame tendinoase.",
          plan: "Hipercolesterolemie familială probabilă. Rosuvastatină 20 mg seara. Dietă săracă în grăsimi saturate. Screening lipidic recomandat copiilor. Profil lipidic și transaminaze la 3 luni.",
        },
        vitals: { sys: 122, dia: 76, hr: 70, weight: 64, height: 166, spo2: 99, temp: 36.6 },
        diagnoses: [{ code: "E78.0", rank: "principal", certainty: "confirmed" }],
        rx: [{ name: "Crestor 20 mg", dci: "Rosuvastatinum", dose: "20 mg", freq: "1 comprimat seara", days: 90 }],
        controlInDays: 90,
      },
      {
        date: "2026-05-12T10:30",
        reason: "Control la 3 luni sub statină",
        note: {
          motiv: "Control la 3 luni. Tolerează bine rosuvastatina, fără mialgii.",
          examen: "Fără modificări față de consultația anterioară.",
          plan: "LDL 131 mg/dL sub rosuvastatină 20 mg — țintă neatinsă (sub 70 mg/dL). Se adaugă ezetimib 10 mg pe zi. Profil lipidic la 3-4 luni.",
        },
        vitals: { sys: 118, dia: 74, hr: 68, weight: 63.4, height: 166, spo2: 99, temp: 36.5 },
        diagnoses: [{ code: "E78.0", rank: "principal", certainty: "confirmed" }],
        rx: [
          { name: "Crestor 20 mg", dci: "Rosuvastatinum", dose: "20 mg", freq: "1 comprimat seara", days: 120 },
          { name: "Ezetrol 10 mg", dci: "Ezetimibum", dose: "10 mg", freq: "1 comprimat pe zi", days: 120 },
        ],
        controlInDays: 120,
      },
    ],
    labs: [
      {
        collected: "2026-01-26",
        lab: "Synevo România",
        doc: "Buletin analize Synevo 26.01.2026.pdf",
        results: [
          ["Colesterol total", "322", "mg/dL", LIPIDS.ct],
          ["LDL colesterol", "238", "mg/dL", LIPIDS.ldl],
          ["HDL colesterol", "58", "mg/dL", LIPIDS.hdl],
          ["Trigliceride", "128", "mg/dL", LIPIDS.tg],
          ["TGP (ALT)", "18", "U/L", "< 33"],
          ["TSH", "2,4", "mUI/L", "0,27 - 4,20"],
        ],
      },
      {
        collected: "2026-05-05",
        lab: "Synevo România",
        results: [
          ["Colesterol total", "208", "mg/dL", LIPIDS.ct],
          ["LDL colesterol", "131", "mg/dL", LIPIDS.ldl],
          ["HDL colesterol", "56", "mg/dL", LIPIDS.hdl],
          ["TGP (ALT)", "24", "U/L", "< 33"],
          ["CK", "96", "U/L", "< 170"],
        ],
      },
      {
        collected: "2026-09-21",
        lab: "Synevo România",
        doc: "Buletin analize Synevo 21.09.2026.pdf",
        results: [
          ["Colesterol total", "170", "mg/dL", LIPIDS.ct],
          ["LDL colesterol", "96", "mg/dL", LIPIDS.ldl],
          ["HDL colesterol", "57", "mg/dL", LIPIDS.hdl],
          ["Trigliceride", "92", "mg/dL", LIPIDS.tg],
          ["TGP (ALT)", "26", "U/L", "< 33"],
        ],
      },
    ],
    issued: [{ name: "Scrisoare medicală — dislipidemie 12.05.2026.pdf", at: "2026-05-12T11:00", visit: 1 }],
    summary: {
      text: "La controlul din 12 mai 2026 colesterolul LDL a scăzut la 131, dar ținta este sub 70. Pe lângă Crestor 20 mg seara am adăugat Ezetrol 10 mg pe zi. Repetați analizele în 3-4 luni.",
      at: "2026-05-12T11:05",
    },
  },
];

export const CARDIOLOGY_PROFILES: AuthoredProfile[] = [...LEGACY.map(convertLegacy), ...NEW];
