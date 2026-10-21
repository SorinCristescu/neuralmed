import type { AuthoredProfile } from "@/lib/demo/blueprint/types";

// The doctor's 10 family-medicine patients (Dr. Ioana Marin).
//
//   f01  SCRIBE (04-mf-diabet.md): type 2 diabetes, labs, reimbursed Rx
//   f02  SCRIBE (03-mf-infectie-respiratorie.md): acute respiratory
//        infection, sick leave
//   f03  hypertension in primary care (pending patient-proposed update)
//   f04  child, vaccination follow-up — the mother is the contact
//   f05  acute low back pain with a sick-leave certificate
//   f06  exertional chest tightness, REFERRED TO CARDIOLOGY: his next
//        appointment is with Dr. Andrei Pop — ties both doctors together
//   f07  Hashimoto hypothyroidism (pending patient-proposed update)
//   f08  asthma + allergic rhinitis, not insured (odd CNP)
//   f09  79-year-old, polymedicated: hypertension, BPH, gonarthrosis
//   f10  preventive check-up; CNP ending in 0 (CNAS simulator → error)
//
// Dates are authored as of AUTHORED_MONDAY (2026-10-05); see dates.ts.

const LIPIDS = { ct: "< 190", ldl: "< 115", hdl: "> 40", tg: "< 150" };

export const FAMILY_PROFILES: AuthoredProfile[] = [
  // ---------------------------------------------------------------------------
  // f01 · SCRIBE. 61-year-old bus driver, type 2 diabetes since 2019,
  // hypertension, obesity. HbA1c drifting up (7,4 → 7,6 → 8,2); the
  // diabetologist added empagliflozin last week (letter in the record).
  // Today: labs reviewed, foot exam, the reimbursed prescription for 90 days.
  {
    key: "f01",
    physician: "doctor",
    firstName: "Gheorghe",
    familyName: "Neagoe",
    sex: "M",
    dob: "1965-03-08",
    cnas: "insured",
    idDoc: "CJ 331870",
    address: "Str. Fântânele nr. 30, bl. M2, ap. 18",
    city: "Cluj-Napoca",
    county: "Cluj",
    postcode: "400294",
    familyDoctor: "Dr. Ioana Marin",
    internalCode: "MF-01214",
    insurance: { house: "CJ", category: "salariat", validFrom: "2026-01-01", validTo: "2026-12-31" },
    allergies: [],
    history: [
      { category: "family", description: "Mama — diabet zaharat tip 2; tatăl — infarct miocardic la 70 de ani", icd10: null, onset: null },
      { category: "personal_pathological", description: "Diabet zaharat tip 2, diagnosticat în 2019", icd10: "E11.9", onset: "2019-04-01", itemCode: "cond.diabet_t2" },
      { category: "personal_pathological", description: "Hipertensiune arterială esențială din 2016", icd10: "I10", onset: "2016-06-01", itemCode: "cond.htn" },
      { category: "personal_pathological", description: "Obezitate grad I", icd10: "E66.0", onset: "2015-01-01" },
      { category: "risk_factor", description: "Șofer profesionist (autobuz), program în ture; sedentar", icd10: null, onset: null, itemCode: "rf.sedentarism" },
      { category: "immunisation", description: "Vaccinare antigripală (octombrie 2025)", icd10: null, onset: "2025-10-20", itemCode: "vac.gripal" },
    ],
    meds: [
      { name: "Siofor 1000 mg", dci: "Metforminum", dose: "1000 mg", freq: "de 2 ori pe zi, la mese", from: "2019-04-15" },
      { name: "Tritace 5 mg", dci: "Ramiprilum", dose: "5 mg", freq: "1 comprimat dimineața", from: "2016-06-20" },
      { name: "Atoris 20 mg", dci: "Atorvastatinum", dose: "20 mg", freq: "1 comprimat seara", from: "2021-09-01" },
      { name: "Jardiance 10 mg", dci: "Empagliflozinum", dose: "10 mg", freq: "1 comprimat dimineața", from: "2026-09-28", external: true },
    ],
    supplements: [],
    visits: [
      {
        date: "2026-03-16T08:40",
        reason: "Control trimestrial diabet zaharat și hipertensiune",
        note: {
          motiv: "Control trimestrial. Fără simptome noi. Glicemii à jeun la domiciliu 120-140 mg/dL.",
          istoric: "Diabet zaharat tip 2 din 2019 sub metformin, HTA sub ramipril.",
          cronice: "Diabet zaharat tip 2 — HbA1c 7,4%. HTA esențială — controlată. Dislipidemie sub statină.",
          examen: "Stare generală bună. Puls 74/min regulat. Picioare: puls pedios prezent bilateral, sensibilitate la monofilament păstrată.",
          investigatii: "Analize din 10.03.2026: HbA1c 7,4%, glicemie 138 mg/dL, creatinină 0,94 mg/dL, LDL 102 mg/dL.",
          screening: ["tensiune", "glicemie", "colesterol"],
          plan: "Dietă hipoglucidică, mers pe jos 30 de minute pe zi. Se continuă tratamentul. Rețetă compensată pe 90 de zile.",
          urmarire: "Control peste 3 luni cu HbA1c.",
        },
        vitals: { sys: 134, dia: 82, hr: 74, weight: 97.5, height: 176, spo2: 97, temp: 36.6, glycemia: 136 },
        diagnoses: [
          { code: "E11.9", rank: "principal", certainty: "confirmed" },
          { code: "I10", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [
          { name: "Siofor 1000 mg", dci: "Metforminum", dose: "1000 mg", freq: "1 comprimat de 2 ori pe zi", days: 90 },
          { name: "Tritace 5 mg", dci: "Ramiprilum", dose: "5 mg", freq: "1 comprimat dimineața", days: 90 },
          { name: "Atoris 20 mg", dci: "Atorvastatinum", dose: "20 mg", freq: "1 comprimat seara", days: 90 },
        ],
        controlInDays: 90,
        durationMin: 20,
      },
      {
        date: "2026-06-22T08:20",
        reason: "Control trimestrial diabet zaharat",
        note: {
          motiv: "Control. Recunoaște abateri de la dietă. Glicemii à jeun 140-160 mg/dL.",
          cronice: "Diabet zaharat tip 2 — HbA1c 7,6%, în creștere. HTA controlată.",
          examen: "TA 138/84 mmHg. Abdomen globulos. Picioare fără leziuni trofice.",
          investigatii: "Analize din 15.06.2026: HbA1c 7,6%, glicemie 152 mg/dL, creatinină 0,96 mg/dL.",
          investigatiiRecomandate: "Consult diabetologic pentru intensificarea tratamentului; fund de ochi.",
          plan: "Consiliere dietetică. Trimitere la diabetologie. Se continuă tratamentul actual.",
          urmarire: "Control după consultul diabetologic, cu analize noi.",
        },
        vitals: { sys: 138, dia: 84, hr: 76, weight: 98.2, height: 176, spo2: 97, temp: 36.5, glycemia: 158 },
        diagnoses: [
          { code: "E11.65", rank: "principal", certainty: "confirmed" },
          { code: "I10", rank: "secondary", certainty: "confirmed" },
          { code: "E66.0", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [
          { name: "Siofor 1000 mg", dci: "Metforminum", dose: "1000 mg", freq: "1 comprimat de 2 ori pe zi", days: 90 },
          { name: "Tritace 5 mg", dci: "Ramiprilum", dose: "5 mg", freq: "1 comprimat dimineața", days: 90 },
          { name: "Atoris 20 mg", dci: "Atorvastatinum", dose: "20 mg", freq: "1 comprimat seara", days: 90 },
        ],
        controlInDays: 90,
        durationMin: 20,
      },
    ],
    labs: [
      {
        collected: "2026-03-10",
        lab: "Synevo România",
        results: [
          ["Hemoglobină glicozilată (HbA1c)", "7,4", "%", "< 5,7"],
          ["Glicemie à jeun", "138", "mg/dL", "70 - 99"],
          ["Creatinină serică", "0,94", "mg/dL", "0,70 - 1,20"],
          ["LDL colesterol", "102", "mg/dL", LIPIDS.ldl],
        ],
      },
      {
        collected: "2026-06-15",
        lab: "Synevo România",
        results: [
          ["Hemoglobină glicozilată (HbA1c)", "7,6", "%", "< 5,7"],
          ["Glicemie à jeun", "152", "mg/dL", "70 - 99"],
          ["Creatinină serică", "0,96", "mg/dL", "0,70 - 1,20"],
        ],
      },
      {
        collected: "2026-09-23",
        lab: "Synevo România",
        doc: "Buletin analize Synevo 23.09.2026.pdf",
        results: [
          ["Hemoglobină glicozilată (HbA1c)", "8,2", "%", "< 5,7"],
          ["Glicemie à jeun", "168", "mg/dL", "70 - 99"],
          ["Creatinină serică", "0,98", "mg/dL", "0,70 - 1,20"],
          ["eGFR (CKD-EPI)", "84", "mL/min/1,73m²", "> 90"],
          ["Microalbuminurie (raport albumină/creatinină)", "28", "mg/g", "< 30"],
          ["Colesterol total", "184", "mg/dL", LIPIDS.ct],
          ["LDL colesterol", "109", "mg/dL", "< 70 (diabetic)"],
          ["HDL colesterol", "38", "mg/dL", LIPIDS.hdl],
          ["Trigliceride", "212", "mg/dL", LIPIDS.tg],
          ["TGP (ALT)", "32", "U/L", "< 41"],
          ["Potasiu seric", "4,5", "mmol/L", "3,5 - 5,1"],
        ],
      },
    ],
    issued: [{ name: "Scrisoare medicală diabetologie 28.09.2026.pdf", at: "2026-09-28T13:00", kind: "external_letter" }],
    referral: {
      visit: 1,
      kind: "specialist",
      recipient: "Ambulatoriu de specialitate — Diabet, nutriție și boli metabolice",
      body: "Vă rog să evaluați pacientul Gheorghe Neagoe, 61 de ani, cu diabet zaharat tip 2 din 2019 sub metformin 1000 mg de două ori pe zi, cu HbA1c în creștere (7,4% → 7,6%) în ciuda aderenței declarate. Asociază HTA esențială sub ramipril 5 mg și obezitate grad I. Funcție renală normală. Vă rog să apreciați oportunitatea intensificării tratamentului. Vă mulțumesc.",
      codes: ["E11.65", "I10"],
      provider: "Ambulatoriu de specialitate diabet",
      question: "Intensificarea tratamentului antidiabetic?",
      targetSpecialty: "diabet",
      at: "2026-06-22T08:45",
    },
    summary: {
      text: "La controlul din 22 iunie 2026 hemoglobina glicozilată a fost 7,6%, puțin peste țintă. Continuați Siofor, Tritace și Atoris, urmați dieta și mergeți pe jos zilnic. V-am trimis la diabetolog pentru ajustarea tratamentului.",
      at: "2026-06-22T09:00",
    },
  },

  // ---------------------------------------------------------------------------
  // f02 · SCRIBE. 34-year-old sales representative, smoker. Seen in February
  // for a periodic check-up. Today: 3 days of fever, sore throat, dry cough
  // → viral upper respiratory infection, symptomatic treatment, sick leave.
  {
    key: "f02",
    physician: "doctor",
    firstName: "Cosmin",
    familyName: "Tudose",
    sex: "M",
    dob: "1992-07-21",
    cnas: "insured",
    idDoc: "CJ 640219",
    address: "Str. Donath nr. 104, ap. 22",
    city: "Cluj-Napoca",
    county: "Cluj",
    postcode: "400290",
    familyDoctor: "Dr. Ioana Marin",
    internalCode: "MF-01388",
    insurance: { house: "CJ", category: "salariat", validFrom: "2026-01-01", validTo: "2026-12-31" },
    allergies: [],
    history: [
      { category: "personal_pathological", description: "Amigdalite acute recurente în copilărie", icd10: null, onset: "2000-01-01", resolved: "2008-01-01" },
      { category: "surgical", description: "Fractură radius stâng, tratată ortopedic (2011)", icd10: null, onset: "2011-07-01" },
      { category: "risk_factor", description: "Fumător, 10 țigări pe zi din 2010", icd10: "Z72.0", onset: "2010-01-01", itemCode: "rf.fumat" },
      { category: "immunisation", description: "Vaccinare dT (rapel, 2022)", icd10: null, onset: "2022-05-01" },
    ],
    meds: [],
    supplements: [{ text: "Vitamina D3 2000 UI", dose: "1 capsulă pe zi, în sezonul rece", from: "2025-11-03", to: "2026-03-31", recordedAt: "2026-02-09T09:30" }],
    visits: [
      {
        date: "2026-02-09T09:20",
        reason: "Examen medical periodic",
        note: {
          motiv: "Examen medical periodic la cererea angajatorului. Fără acuze.",
          examen: "Stare generală bună. Murmur vezicular prezent bilateral, fără raluri. Zgomote cardiace ritmice. Abdomen suplu, nedureros.",
          investigatii: "Hemogramă, glicemie și profil lipidic în limite normale.",
          screening: ["tensiune", "glicemie", "colesterol"],
          context: "Agent de vânzări, conduce zilnic 150-200 km. Locuiește cu partenera.",
          plan: "Consiliere pentru renunțarea la fumat; îi propun linia Stop Fumat. Activitate fizică regulată.",
          urmarire: "Control anual.",
        },
        vitals: { sys: 126, dia: 78, hr: 72, weight: 82, height: 181, spo2: 98, temp: 36.5 },
        diagnoses: [
          { code: "Z00.0", rank: "principal", certainty: "confirmed" },
          { code: "Z72.0", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [],
        rxKind: "simple",
        controlInDays: 365,
        durationMin: 20,
      },
    ],
    labs: [
      {
        collected: "2026-02-05",
        lab: "Synevo România",
        doc: "Buletin analize Synevo 05.02.2026.pdf",
        results: [
          ["Hemoglobină", "15,4", "g/dL", "13,0 - 17,0"],
          ["Leucocite", "7,1", "×10³/µL", "4,0 - 10,0"],
          ["Trombocite", "248", "×10³/µL", "150 - 400"],
          ["Glicemie à jeun", "91", "mg/dL", "70 - 99"],
          ["Colesterol total", "182", "mg/dL", LIPIDS.ct],
          ["TGP (ALT)", "28", "U/L", "< 41"],
        ],
      },
    ],
    issued: [{ name: "Fișă de aptitudine — examen periodic 09.02.2026.pdf", at: "2026-02-09T09:40", visit: 0 }],
    summary: {
      text: "La examenul din 9 februarie 2026 analizele au fost normale. Vă recomand să renunțați la fumat și să faceți mișcare regulat. Ne vedem la controlul anual.",
      at: "2026-02-09T09:45",
    },
  },

  // ---------------------------------------------------------------------------
  // f03 · 67-year-old retired accountant, hypertension and dyslipidaemia
  // followed in primary care; reimbursed prescriptions every 3 months. She
  // filled the pre-visit form with a new address → pending proposal.
  {
    key: "f03",
    physician: "doctor",
    firstName: "Elisabeta",
    familyName: "Matei",
    sex: "F",
    dob: "1959-05-02",
    cnas: "insured",
    idDoc: "CJ 128406",
    address: "Str. Moților nr. 64, ap. 3",
    city: "Cluj-Napoca",
    county: "Cluj",
    postcode: "400370",
    familyDoctor: "Dr. Ioana Marin",
    internalCode: "MF-00877",
    insurance: { house: "CJ", category: "pensionar", validFrom: "2026-01-01", validTo: "2026-12-31", exemption: "pensionar cu venituri sub plafon" },
    allergies: [
      {
        text: "Ampicilină",
        type: "medication",
        code: "alg.peniciline",
        reaction: "Erupție maculo-papulară",
        severity: "moderate",
        onset: "1998-01-01",
        source: "physician",
        confirmed: true,
        notes: "Se evită aminopenicilinele.",
      },
    ],
    history: [
      { category: "family", description: "Tatăl — accident vascular cerebral la 74 de ani", icd10: null, onset: null },
      { category: "personal_pathological", description: "Hipertensiune arterială esențială din 2012", icd10: "I10", onset: "2012-09-01", itemCode: "cond.htn" },
      { category: "personal_pathological", description: "Dislipidemie mixtă din 2018", icd10: "E78.2", onset: "2018-03-01", itemCode: "cond.dislipidemie" },
      { category: "personal_physiological", description: "Menopauză la 50 de ani", icd10: null, onset: "2009-01-01" },
      { category: "immunisation", description: "Vaccinare antigripală anuală; vaccin pneumococic (2025)", icd10: null, onset: "2025-10-06", itemCode: "vac.gripal" },
    ],
    meds: [
      { name: "Enap 10 mg", dci: "Enalaprilum", dose: "10 mg", freq: "1 comprimat dimineața", from: "2012-10-01" },
      { name: "Tertensif SR 1,5 mg", dci: "Indapamidum", dose: "1,5 mg", freq: "1 comprimat dimineața", from: "2020-02-10" },
      { name: "Simvastatin 20 mg", dci: "Simvastatinum", dose: "20 mg", freq: "1 comprimat seara", from: "2018-03-15" },
    ],
    supplements: [{ text: "Calciu + vitamina D3", dose: "1 comprimat pe zi", from: "2024-01-10", recordedAt: "2026-04-06T09:00" }],
    visits: [
      {
        date: "2026-01-12T09:00",
        reason: "Control trimestrial HTA, rețetă compensată",
        note: {
          motiv: "Control trimestrial și reînnoirea rețetei. Fără acuze. Tensiuni la domiciliu 130-135/80 mmHg.",
          cronice: "HTA esențială — controlată. Dislipidemie mixtă — sub statină.",
          examen: "Zgomote cardiace ritmice. Murmur vezicular prezent. Fără edeme gambiere.",
          screening: ["tensiune"],
          plan: "Se continuă tratamentul. Regim hiposodat.",
          urmarire: "Control peste 3 luni.",
        },
        vitals: { sys: 132, dia: 80, hr: 70, weight: 71, height: 160, spo2: 97, temp: 36.4 },
        diagnoses: [
          { code: "I10", rank: "principal", certainty: "confirmed" },
          { code: "E78.2", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [
          { name: "Enap 10 mg", dci: "Enalaprilum", dose: "10 mg", freq: "1 comprimat dimineața", days: 90 },
          { name: "Tertensif SR 1,5 mg", dci: "Indapamidum", dose: "1,5 mg", freq: "1 comprimat dimineața", days: 90 },
          { name: "Simvastatin 20 mg", dci: "Simvastatinum", dose: "20 mg", freq: "1 comprimat seara", days: 90 },
        ],
        controlInDays: 90,
        durationMin: 20,
      },
      {
        date: "2026-04-06T08:40",
        reason: "Control trimestrial cu analize",
        note: {
          motiv: "Control trimestrial. Ocazional amețeli la ridicarea bruscă din pat.",
          cronice: "HTA esențială — controlată. Dislipidemie — LDL 118 mg/dL.",
          examen: "TA culcat 134/80, în ortostatism 126/78 mmHg — fără hipotensiune ortostatică semnificativă.",
          investigatii: "Analize din 30.03.2026: creatinină 0,82 mg/dL, potasiu 3,9 mmol/L, LDL 118 mg/dL.",
          plan: "Ridicare lentă din pat, hidratare. Se continuă tratamentul. Simvastatina se menține; reevaluare lipidică la 6 luni.",
          urmarire: "Control peste 3 luni.",
        },
        vitals: { sys: 134, dia: 80, hr: 72, weight: 70.4, height: 160, spo2: 97, temp: 36.5 },
        diagnoses: [
          { code: "I10", rank: "principal", certainty: "confirmed" },
          { code: "E78.2", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [
          { name: "Enap 10 mg", dci: "Enalaprilum", dose: "10 mg", freq: "1 comprimat dimineața", days: 90 },
          { name: "Tertensif SR 1,5 mg", dci: "Indapamidum", dose: "1,5 mg", freq: "1 comprimat dimineața", days: 90 },
          { name: "Simvastatin 20 mg", dci: "Simvastatinum", dose: "20 mg", freq: "1 comprimat seara", days: 90 },
        ],
        controlInDays: 90,
        durationMin: 20,
      },
      {
        date: "2026-07-06T09:20",
        reason: "Control trimestrial, rețetă compensată",
        note: {
          motiv: "Control trimestrial. Fără amețeli. Tensiuni la domiciliu 125-135/75-80 mmHg.",
          cronice: "HTA esențială — controlată.",
          examen: "Zgomote cardiace ritmice, fără sufluri. Fără edeme.",
          plan: "Se continuă tratamentul. Vaccinare antigripală în octombrie.",
          urmarire: "Control peste 3 luni, cu profil lipidic.",
        },
        vitals: { sys: 128, dia: 78, hr: 70, weight: 70, height: 160, spo2: 98, temp: 36.6 },
        diagnoses: [{ code: "I10", rank: "principal", certainty: "confirmed" }],
        rx: [
          { name: "Enap 10 mg", dci: "Enalaprilum", dose: "10 mg", freq: "1 comprimat dimineața", days: 90 },
          { name: "Tertensif SR 1,5 mg", dci: "Indapamidum", dose: "1,5 mg", freq: "1 comprimat dimineața", days: 90 },
          { name: "Simvastatin 20 mg", dci: "Simvastatinum", dose: "20 mg", freq: "1 comprimat seara", days: 90 },
        ],
        controlInDays: 90,
        durationMin: 20,
      },
    ],
    labs: [
      {
        collected: "2026-03-30",
        lab: "MedLife",
        doc: "Buletin analize MedLife 30.03.2026.pdf",
        results: [
          ["Creatinină serică", "0,82", "mg/dL", "0,50 - 0,90"],
          ["Potasiu seric", "3,9", "mmol/L", "3,5 - 5,1"],
          ["Sodiu seric", "138", "mmol/L", "136 - 145"],
          ["Colesterol total", "201", "mg/dL", LIPIDS.ct],
          ["LDL colesterol", "118", "mg/dL", LIPIDS.ldl],
          ["Trigliceride", "164", "mg/dL", LIPIDS.tg],
          ["Glicemie à jeun", "97", "mg/dL", "70 - 99"],
        ],
      },
    ],
    issued: [
      { name: "ECG de repaus 06.04.2026.pdf", at: "2026-04-06T09:00", visit: 1 },
      { name: "Rețetă compensată 06.07.2026.pdf", at: "2026-07-06T09:40", visit: 2 },
    ],
    summary: {
      text: "La controlul din 6 iulie 2026 tensiunea a fost 128 cu 78, foarte bine. Continuați Enap, Tertensif și Simvastatin. Ne vedem peste 3 luni, cu analize de colesterol.",
      at: "2026-07-06T09:40",
    },
  },

  // ---------------------------------------------------------------------------
  // f04 · 6-year-old boy, vaccination schedule followed in the cabinet
  // (MMR dose 2 at 5, DTPa-IPV at 6), one acute otitis. The mother is the
  // contact; the school-entry certificate was issued at the 6-year check.
  {
    key: "f04",
    physician: "doctor",
    firstName: "Matei",
    familyName: "Florea",
    sex: "M",
    dob: "2020-05-14",
    cnas: "insured",
    idDoc: "Certificat de naștere N 482211",
    address: "Str. Grigore Alexandrescu nr. 12, ap. 40",
    city: "Cluj-Napoca",
    county: "Cluj",
    postcode: "400560",
    familyDoctor: "Dr. Ioana Marin",
    internalCode: "MF-02031",
    guardian: { name: "Alina Florea", relation: "mamă" },
    insurance: { house: "CJ", category: "copil sub 18 ani", validFrom: "2020-05-14", exemption: "copil — asigurat fără plata contribuției" },
    allergies: [],
    history: [
      { category: "personal_physiological", description: "Născut la termen, 3 450 g, Apgar 10; dezvoltare psihomotorie normală", icd10: null, onset: "2020-05-14" },
      { category: "personal_pathological", description: "Otită medie acută dreaptă (februarie 2026), vindecată", icd10: "H66.9", onset: "2026-02-10", resolved: "2026-02-24", originVisit: 1 },
      { category: "immunisation", description: "Vaccinări conform calendarului național până la 4 ani (BCG, Hep B, hexavalent, pneumococic, ROR doza 1)", icd10: null, onset: "2024-05-20" },
      { category: "immunisation", description: "ROR doza 2 (la 5 ani)", icd10: null, onset: "2025-05-19", originVisit: 0 },
      { category: "immunisation", description: "DTPa-VPI (la 6 ani)", icd10: null, onset: "2026-05-18", originVisit: 2 },
    ],
    meds: [],
    supplements: [{ text: "Vitamina D3 picături 400 UI", dose: "1 picătură pe zi, octombrie-aprilie", from: "2025-10-01", recordedAt: "2026-05-18T10:00" }],
    visits: [
      {
        date: "2025-05-19T10:00",
        reason: "Bilanț de sănătate la 5 ani și vaccinare ROR",
        note: {
          motiv: "Bilanț de sănătate la 5 ani și vaccinare ROR doza a doua. Însoțit de mamă.",
          examen: "Stare generală bună. Greutate 19 kg, înălțime 111 cm — percentile normale. Faringe normal, murmur vezicular fiziologic, zgomote cardiace ritmice.",
          vaccinari: "S-a administrat ROR doza 2, intramuscular, brațul stâng. Fără reacții imediate.",
          screening: ["acuitate_vizuala", "audiometrie"],
          plan: "Paracetamol sirop la febră peste 38,5 °C în primele zile după vaccin.",
          urmarire: "Bilanț și vaccin DTPa-VPI la 6 ani.",
        },
        vitals: { sys: 98, dia: 60, hr: 96, weight: 19, height: 111, spo2: 99, temp: 36.6 },
        diagnoses: [
          { code: "Z00.1", rank: "principal", certainty: "confirmed" },
          { code: "Z27.4", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [],
        rxKind: "simple",
        controlInDays: 365,
        durationMin: 20,
      },
      {
        date: "2026-02-10T16:00",
        reason: "Otalgie dreaptă și febră de o zi",
        note: {
          motiv: "Otalgie dreaptă și febră 38,7 °C de o zi, după o răceală de 4 zile. Însoțit de mamă.",
          examen: "Timpan drept congestiv, bombat. Faringe congestiv. Murmur vezicular fiziologic.",
          plan: "Amoxicilină 80 mg/kg/zi în 2 prize, 7 zile. Paracetamol la febră. Spălături nazale cu ser fiziologic.",
          urmarire: "Control la 48-72 de ore dacă febra persistă; control la terminarea tratamentului.",
        },
        vitals: { sys: 100, dia: 62, hr: 118, weight: 21, height: 116, spo2: 98, temp: 38.4 },
        diagnoses: [{ code: "H66.9", rank: "principal", certainty: "confirmed" }],
        rx: [
          { name: "Amoxicilină 250 mg/5 ml pulbere pentru suspensie orală", dci: "Amoxicillinum", dose: "8,5 ml", freq: "de 2 ori pe zi", days: 7 },
          { name: "Paracetamol 120 mg/5 ml sirop", dci: "Paracetamolum", dose: "10 ml", freq: "la nevoie, maximum 4 doze pe zi", days: 5 },
        ],
        rxKind: "compensated",
        controlInDays: 7,
        durationMin: 15,
      },
      {
        date: "2026-05-18T09:40",
        reason: "Bilanț de sănătate la 6 ani, vaccinare DTPa-VPI, adeverință pentru școală",
        note: {
          motiv: "Bilanț la 6 ani înainte de înscrierea la clasa pregătitoare; vaccinare DTPa-VPI. Însoțit de mamă.",
          examen: "Stare generală bună. Greutate 22 kg, înălțime 118 cm. Acuitate vizuală 1 bilateral. Timpane normale. Dentiție temporară, două carii.",
          vaccinari: "S-a administrat DTPa-VPI, intramuscular, brațul drept. Calendar vaccinal la zi.",
          screening: ["acuitate_vizuala", "audiometrie"],
          plan: "Control stomatologic pentru carii. Adeverință medicală pentru înscrierea la școală.",
          urmarire: "Bilanț anual; următorul vaccin (dTpa) la 14 ani.",
        },
        vitals: { sys: 100, dia: 62, hr: 92, weight: 22, height: 118, spo2: 99, temp: 36.5 },
        diagnoses: [
          { code: "Z00.1", rank: "principal", certainty: "confirmed" },
          { code: "Z27.1", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [],
        rxKind: "simple",
        controlInDays: 365,
        durationMin: 20,
      },
    ],
    labs: [
      {
        collected: "2026-05-12",
        lab: "Synevo România",
        results: [
          ["Hemoglobină", "12,4", "g/dL", "11,5 - 14,5"],
          ["Leucocite", "8,2", "×10³/µL", "5,0 - 14,5"],
          ["Feritină", "32", "ng/mL", "10 - 140"],
          ["Examen coproparazitologic", "negativ", "", "negativ"],
        ],
      },
    ],
    issued: [{ name: "Adeverință medicală înscriere școală 18.05.2026.pdf", at: "2026-05-18T10:10", visit: 2 }],
    certificate: {
      visit: 2,
      kind: "attestation",
      series: "MF",
      number: "2026-0188",
      icd10: "Z00.1",
      text: "Copilul Matei Florea este clinic sănătos, cu vaccinările conform calendarului național la zi, apt pentru frecventarea învățământului primar.",
      at: "2026-05-18T10:10",
    },
    summary: {
      text: "La bilanțul din 18 mai 2026 Matei s-a dezvoltat normal și a primit vaccinul DTPa-VPI. Calendarul de vaccinări este la zi. Vă rog să mergeți cu el la stomatolog pentru cele două carii.",
      at: "2026-05-18T10:15",
    },
  },

  // ---------------------------------------------------------------------------
  // f05 · 45-year-old construction foreman. Acute low back pain after lifting,
  // last Monday: NSAID + muscle relaxant, 7 days of sick leave (certificate
  // issued). Control booked this week.
  {
    key: "f05",
    physician: "doctor",
    firstName: "Florin",
    familyName: "Stanciu",
    sex: "M",
    dob: "1981-01-27",
    cnas: "insured",
    idDoc: "CJ 774152",
    address: "Str. Bucium nr. 3, bl. A4, ap. 12",
    city: "Cluj-Napoca",
    county: "Cluj",
    postcode: "400603",
    familyDoctor: "Dr. Ioana Marin",
    internalCode: "MF-01672",
    insurance: { house: "CJ", category: "salariat", validFrom: "2026-01-01", validTo: "2026-12-31" },
    allergies: [],
    history: [
      { category: "personal_pathological", description: "Episod de lombalgie acută în 2023, remis în 10 zile", icd10: "M54.5", onset: "2023-03-01", resolved: "2023-03-12" },
      { category: "personal_pathological", description: "Supraponderal (IMC 29)", icd10: null, onset: null },
      { category: "risk_factor", description: "Muncă fizică grea (ridicare de greutăți)", icd10: null, onset: null },
    ],
    meds: [
      { name: "Arcoxia 90 mg", dci: "Etoricoxibum", dose: "90 mg", freq: "1 comprimat pe zi, după masă", from: "2026-09-28", to: "2026-10-04" },
      { name: "Mydocalm 150 mg", dci: "Tolperisonum", dose: "150 mg", freq: "de 3 ori pe zi", from: "2026-09-28", to: "2026-10-04" },
    ],
    supplements: [],
    visits: [
      {
        date: "2026-03-02T15:00",
        reason: "Examen medical periodic",
        note: {
          motiv: "Control anual. Fără acuze.",
          examen: "TA 134/86 mmHg. Abdomen suplu. Coloană lombară cu mobilitate păstrată.",
          screening: ["tensiune", "glicemie", "colesterol"],
          context: "Șef de echipă în construcții; muncă fizică solicitantă.",
          plan: "Reducere ponderală, exerciții pentru musculatura paravertebrală, tehnică corectă de ridicare a greutăților.",
          urmarire: "Control anual; TA la 6 luni.",
        },
        vitals: { sys: 134, dia: 86, hr: 76, weight: 92, height: 177, spo2: 98, temp: 36.6 },
        diagnoses: [{ code: "Z00.0", rank: "principal", certainty: "confirmed" }],
        rx: [],
        rxKind: "simple",
        controlInDays: 365,
        durationMin: 20,
      },
      {
        date: "2026-09-28T08:00",
        reason: "Durere lombară acută după efort de ridicare",
        note: {
          motiv: "Durere lombară joasă apărută brusc acum două zile, la ridicarea unui sac de ciment. Iradiere în fesa dreaptă, fără iradiere sub genunchi.",
          istoric: "Episod similar în 2023, remis în 10 zile.",
          examen: "Contractură paravertebrală lombară bilaterală. Lasègue negativ bilateral. Forță și reflexe osteotendinoase normale la membrele inferioare. Fără tulburări sfincteriene.",
          plan: "Repaus relativ, fără ridicare de greutăți. Etoricoxib 90 mg pe zi, tolperison 150 mg de 3 ori pe zi, 7 zile. Căldură local. Concediu medical 7 zile.",
          urmarire: "Control la sfârșitul concediului medical; mai devreme dacă apar amorțeli sau slăbiciune în picioare.",
        },
        vitals: { sys: 138, dia: 88, hr: 80, weight: 93, height: 177, spo2: 98, temp: 36.7 },
        diagnoses: [{ code: "M54.5", rank: "principal", certainty: "confirmed" }],
        rx: [
          { name: "Arcoxia 90 mg", dci: "Etoricoxibum", dose: "90 mg", freq: "1 comprimat pe zi, după masă", days: 7 },
          { name: "Mydocalm 150 mg", dci: "Tolperisonum", dose: "150 mg", freq: "1 comprimat de 3 ori pe zi", days: 7 },
        ],
        rxKind: "simple",
        controlInDays: 7,
        durationMin: 20,
      },
    ],
    labs: [
      {
        collected: "2026-02-26",
        lab: "Synevo România",
        doc: "Buletin analize Synevo 26.02.2026.pdf",
        results: [
          ["Hemoglobină", "15,1", "g/dL", "13,0 - 17,0"],
          ["Leucocite", "6,8", "×10³/µL", "4,0 - 10,0"],
          ["Glicemie à jeun", "94", "mg/dL", "70 - 99"],
          ["Colesterol total", "204", "mg/dL", "< 200"],
          ["Creatinină", "0,96", "mg/dL", "0,70 - 1,20"],
        ],
      },
    ],
    issued: [
      { name: "Fișă de aptitudine — examen periodic 02.03.2026.pdf", at: "2026-03-02T15:20", visit: 0 },
      { name: "Certificat de concediu medical 28.09.2026.pdf", at: "2026-09-28T08:20", visit: 1 },
    ],
    certificate: {
      visit: 1,
      kind: "sick_leave",
      series: "CCMAM",
      number: "4021876",
      icd10: "M54.5",
      text: "Lombalgie acută după efort fizic; incapacitate temporară de muncă.",
      at: "2026-09-28T08:20",
      start: "2026-09-28",
      end: "2026-10-04",
    },
    summary: {
      text: "La consultația din 28 septembrie 2026: durere lombară după efort. Luați Arcoxia o dată pe zi și Mydocalm de trei ori pe zi, 7 zile, și evitați ridicarea greutăților. Aveți concediu medical 7 zile. Reveniți imediat dacă apar amorțeli sau slăbiciune în picioare.",
      at: "2026-09-28T08:25",
    },
  },

  // ---------------------------------------------------------------------------
  // f06 · 55-year-old taxi driver, hypertensive, ex-smoker: chest tightness
  // on climbing stairs for 3 weeks. ECG: flattened T waves V5-V6. Aspirin and
  // nitroglycerin spray started, REFERRED to cardiology — his next
  // appointment is with Dr. Andrei Pop (owner) this week.
  {
    key: "f06",
    physician: "doctor",
    firstName: "Ion",
    familyName: "Bălan",
    sex: "M",
    dob: "1970-10-30",
    cnas: "insured",
    idDoc: "CJ 245598",
    address: "Bd. 21 Decembrie 1989 nr. 120, ap. 7",
    city: "Cluj-Napoca",
    county: "Cluj",
    postcode: "400124",
    familyDoctor: "Dr. Ioana Marin",
    internalCode: "MF-01045",
    insurance: { house: "CJ", category: "PFA (contribuabil)", validFrom: "2026-01-01", validTo: "2026-12-31" },
    allergies: [],
    history: [
      { category: "family", description: "Fratele — infarct miocardic la 54 de ani", icd10: null, onset: null, itemCode: "fam.infarct_precoce" },
      { category: "personal_pathological", description: "Hipertensiune arterială esențială din 2022", icd10: "I10", onset: "2022-02-01", itemCode: "cond.htn" },
      { category: "personal_pathological", description: "Dislipidemie, netratată", icd10: "E78.5", onset: "2026-04-20", originVisit: 0 },
      { category: "risk_factor", description: "Fost fumător (25 pachete-an), a renunțat în 2021", icd10: null, onset: null, itemCode: "rf.fumat_fost" },
      { category: "personal_pathological", description: "Durere toracică la efort de 3 săptămâni, în evaluare cardiologică", icd10: "R07.4", onset: "2026-09-08", originVisit: 1 },
    ],
    meds: [
      { name: "Co-Prenessa 4 mg/1,25 mg", dci: "Perindoprilum + Indapamidum", dose: "4 mg/1,25 mg", freq: "1 comprimat dimineața", from: "2022-02-14" },
      { name: "Aspenter 75 mg", dci: "Acidum acetylsalicylicum", dose: "75 mg", freq: "1 comprimat pe zi, după masă", from: "2026-09-29" },
      { name: "Nitromint spray sublingual 0,4 mg/doză", dci: "Nitroglycerinum", dose: "1 puf", freq: "la durere, maximum 3 pufuri la 5 minute", from: "2026-09-29" },
    ],
    supplements: [],
    visits: [
      {
        date: "2026-04-20T10:20",
        reason: "Control HTA, analize",
        note: {
          motiv: "Control semestrial HTA. Asimptomatic. Tensiuni la domiciliu 135-145/85 mmHg.",
          cronice: "HTA esențială sub perindopril/indapamidă.",
          examen: "Zgomote cardiace ritmice, fără sufluri. Fără edeme.",
          investigatii: "Profil lipidic din 14.04.2026: LDL 148 mg/dL.",
          screening: ["tensiune", "colesterol", "glicemie"],
          plan: "Dietă săracă în grăsimi saturate, mișcare. Reevaluare lipidică la 3 luni; statină dacă LDL rămâne crescut.",
          urmarire: "Control peste 6 luni.",
        },
        vitals: { sys: 142, dia: 88, hr: 78, weight: 88, height: 174, spo2: 97, temp: 36.6 },
        diagnoses: [
          { code: "I10", rank: "principal", certainty: "confirmed" },
          { code: "E78.5", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [{ name: "Co-Prenessa 4 mg/1,25 mg", dci: "Perindoprilum + Indapamidum", dose: "4 mg/1,25 mg", freq: "1 comprimat dimineața", days: 90 }],
        controlInDays: 180,
        durationMin: 20,
      },
      {
        date: "2026-09-29T11:00",
        reason: "Senzație de apăsare toracică la urcatul scărilor",
        note: {
          motiv: "De 3 săptămâni, senzație de apăsare retrosternală la urcatul a 2-3 etaje, care cedează în 2-3 minute de repaus. Fără durere în repaus, fără sincopă.",
          istoric: "HTA din 2022, fost fumător, frate cu infarct la 54 de ani. Dislipidemie netratată.",
          examen: "TA 148/90 mmHg. Zgomote cardiace ritmice, fără sufluri. Murmur vezicular prezent bilateral.",
          investigatii: "EKG în cabinet: ritm sinusal 76/min, unde T aplatizate în V5-V6, fără supradenivelare ST.",
          investigatiiRecomandate: "Consult cardiologic cu test de efort; profil lipidic, glicemie, creatinină.",
          plan: "Aspirină 75 mg pe zi. Nitroglicerină spray sublingual la durere. Evitarea efortului intens până la evaluarea cardiologică. Trimitere la cardiologie (Dr. Andrei Pop).",
          urmarire: "La durere în repaus sau care nu cedează la nitroglicerină în 5 minute — 112.",
        },
        vitals: { sys: 148, dia: 90, hr: 76, weight: 89, height: 174, spo2: 97, temp: 36.5 },
        diagnoses: [
          { code: "R07.4", rank: "principal", certainty: "confirmed" },
          { code: "I10", rank: "secondary", certainty: "confirmed" },
          { code: "I20.8", rank: "secondary", certainty: "suspected" },
        ],
        rx: [
          { name: "Aspenter 75 mg", dci: "Acidum acetylsalicylicum", dose: "75 mg", freq: "1 comprimat pe zi", days: 30 },
          { name: "Nitromint spray sublingual", dci: "Nitroglycerinum", dose: "0,4 mg", freq: "1 puf la durere", days: 30 },
        ],
        controlInDays: 14,
        durationMin: 20,
      },
    ],
    labs: [
      {
        collected: "2026-04-14",
        lab: "Synevo România",
        results: [
          ["Colesterol total", "232", "mg/dL", LIPIDS.ct],
          ["LDL colesterol", "148", "mg/dL", LIPIDS.ldl],
          ["HDL colesterol", "39", "mg/dL", LIPIDS.hdl],
          ["Trigliceride", "176", "mg/dL", LIPIDS.tg],
          ["Glicemie à jeun", "104", "mg/dL", "70 - 99"],
          ["Creatinină serică", "1,02", "mg/dL", "0,70 - 1,20"],
        ],
      },
    ],
    issued: [{ name: "Bilet de trimitere cardiologie 29.09.2026.pdf", at: "2026-09-29T11:25", visit: 1 }],
    referral: {
      visit: 1,
      kind: "specialist",
      recipient: "Dr. Andrei Pop, medic primar cardiologie",
      body: "Vă rog să evaluați pacientul Ion Bălan, 55 de ani, hipertensiv din 2022 (perindopril/indapamidă 4/1,25 mg), fost fumător, cu frate cu infarct miocardic la 54 de ani și LDL 148 mg/dL netratat, care prezintă de 3 săptămâni apăsare retrosternală la efort (2-3 etaje), cedând la repaus. EKG: ritm sinusal 76/min, unde T aplatizate V5-V6. Am inițiat aspirină 75 mg și nitroglicerină sublingual la nevoie. Suspiciune de angină pectorală de efort — vă rog test de efort și conduită. Vă mulțumesc.",
      codes: ["R07.4", "I10"],
      provider: "Cabinet cardiologie",
      question: "Angină pectorală de efort? Test de efort și conduită.",
      targetSpecialty: "cardiologie",
      at: "2026-09-29T11:25",
    },
    summary: {
      text: "La consultația din 29 septembrie 2026 v-am trimis la cardiolog pentru apăsarea în piept la efort. Luați Aspenter 75 mg zilnic și folosiți spray-ul Nitromint sub limbă dacă apare durerea. Evitați efortul mare până la consult. Dacă durerea apare în repaus sau nu trece în 5 minute, sunați la 112.",
      at: "2026-09-29T11:30",
    },
  },

  // ---------------------------------------------------------------------------
  // f07 · 42-year-old primary-school teacher, Hashimoto hypothyroidism on
  // levothyroxine, dose adjusted in January. Proposed a new ID card number
  // through the pre-visit form → pending proposal.
  {
    key: "f07",
    physician: "doctor",
    firstName: "Simona",
    familyName: "Rădulescu",
    sex: "F",
    dob: "1984-09-12",
    cnas: "insured",
    idDoc: "CJ 506633",
    address: "Str. Horea nr. 18, ap. 6",
    city: "Cluj-Napoca",
    county: "Cluj",
    postcode: "400174",
    familyDoctor: "Dr. Ioana Marin",
    internalCode: "MF-01530",
    insurance: { house: "CJ", category: "salariat", validFrom: "2026-01-01", validTo: "2026-12-31" },
    allergies: [
      {
        text: "Nichel",
        type: "substance",
        code: "alg.nichel",
        reaction: "Dermatită de contact",
        severity: "mild",
        onset: null,
        source: "patient_declared",
        confirmed: true,
        notes: "La bijuterii și catarame.",
      },
    ],
    history: [
      { category: "family", description: "Mama și sora — tiroidită Hashimoto", icd10: null, onset: null },
      { category: "personal_pathological", description: "Tiroidită cronică autoimună (Hashimoto) cu hipotiroidie, din 2019", icd10: "E03.9", onset: "2019-10-01" },
      { category: "personal_physiological", description: "G1P1, cezariană în 2014", icd10: null, onset: "2014-06-01" },
      { category: "surgical", description: "Operație cezariană (2014)", icd10: null, onset: "2014-06-01" },
    ],
    meds: [
      { name: "Euthyrox 75 mcg", dci: "Levothyroxinum", dose: "75 mcg", freq: "1 comprimat dimineața, pe nemâncate", from: "2026-01-19" },
      { name: "Euthyrox 50 mcg", dci: "Levothyroxinum", dose: "50 mcg", freq: "1 comprimat dimineața, pe nemâncate", from: "2019-11-01", to: "2026-01-19" },
    ],
    supplements: [{ text: "Seleniu 100 mcg", dose: "1 comprimat pe zi", from: "2025-06-01", recordedAt: "2026-01-19T12:00" }],
    visits: [
      {
        date: "2026-01-19T12:00",
        reason: "Oboseală, frilozitate; control tiroidian",
        note: {
          motiv: "Oboseală accentuată, frilozitate și constipație de aproximativ două luni, sub Euthyrox 50 mcg.",
          cronice: "Tiroidită Hashimoto cu hipotiroidie din 2019.",
          examen: "Tegumente uscate. Tiroidă nepalpabilă. Puls 62/min regulat.",
          investigatii: "TSH 7,8 mUI/L, FT4 10,9 pmol/L (analize din 14.01.2026).",
          plan: "Se crește doza: Euthyrox 75 mcg dimineața, pe nemâncate, cu 30 de minute înainte de cafea.",
          urmarire: "TSH la 6-8 săptămâni de la schimbarea dozei.",
        },
        vitals: { sys: 118, dia: 76, hr: 62, weight: 66, height: 165, spo2: 99, temp: 36.3 },
        diagnoses: [{ code: "E03.9", rank: "principal", certainty: "confirmed" }],
        rx: [{ name: "Euthyrox 75 mcg", dci: "Levothyroxinum", dose: "75 mcg", freq: "1 comprimat dimineața", days: 90 }],
        controlInDays: 60,
        durationMin: 20,
      },
      {
        date: "2026-07-20T12:20",
        reason: "Control tiroidian",
        note: {
          motiv: "Control. Se simte bine, oboseala a dispărut.",
          cronice: "Hipotiroidie autoimună — eutiroidie sub tratament.",
          investigatii: "TSH 2,1 mUI/L (analize din 15.07.2026).",
          plan: "Se continuă Euthyrox 75 mcg.",
          urmarire: "TSH la 6 luni.",
        },
        vitals: { sys: 116, dia: 74, hr: 70, weight: 64.5, height: 165, spo2: 99, temp: 36.6 },
        diagnoses: [{ code: "E03.9", rank: "principal", certainty: "confirmed" }],
        rx: [{ name: "Euthyrox 75 mcg", dci: "Levothyroxinum", dose: "75 mcg", freq: "1 comprimat dimineața", days: 90 }],
        controlInDays: 180,
        durationMin: 20,
      },
    ],
    labs: [
      {
        collected: "2026-01-14",
        lab: "Regina Maria",
        results: [
          ["TSH", "7,8", "mUI/L", "0,27 - 4,20"],
          ["FT4", "10,9", "pmol/L", "12,0 - 22,0"],
          ["Anticorpi anti-TPO", "412", "UI/mL", "< 34"],
        ],
      },
      {
        collected: "2026-07-15",
        lab: "Regina Maria",
        doc: "Buletin analize Regina Maria 15.07.2026.pdf",
        results: [
          ["TSH", "2,1", "mUI/L", "0,27 - 4,20"],
          ["FT4", "15,8", "pmol/L", "12,0 - 22,0"],
          ["Hemoglobină", "12,9", "g/dL", "12,0 - 15,5"],
        ],
      },
    ],
    issued: [
      { name: "Ecografie tiroidiană 26.01.2026.pdf", at: "2026-01-26T10:00", kind: "imaging" },
      { name: "Rețetă compensată 20.07.2026.pdf", at: "2026-07-20T12:40", visit: 1 },
    ],
    summary: {
      text: "La controlul din 20 iulie 2026 analizele tiroidiene sunt normale. Continuați Euthyrox 75 mcg dimineața, pe nemâncate. Repetăm TSH peste 6 luni.",
      at: "2026-07-20T12:35",
    },
  },

  // ---------------------------------------------------------------------------
  // f08 · 28-year-old freelance translator (no CNAS contributions → odd CNP),
  // asthma since childhood + pollen rhinitis; aspirin-induced bronchospasm.
  // Spring flare → maintenance inhaler stepped up.
  {
    key: "f08",
    physician: "doctor",
    firstName: "Bianca",
    familyName: "Cojocaru",
    sex: "F",
    dob: "1998-04-16",
    cnas: "uninsured",
    idDoc: "CJ 871240",
    address: "Str. Pasteur nr. 52, ap. 9",
    city: "Cluj-Napoca",
    county: "Cluj",
    postcode: "400349",
    familyDoctor: "Dr. Ioana Marin",
    internalCode: "MF-02215",
    insurance: { house: "CJ", category: "persoană fără venituri (neasigurată)", validFrom: "2026-01-01" },
    allergies: [
      {
        text: "Aspirină și alte AINS",
        type: "medication",
        code: "alg.salicilati",
        atc: "N02BA",
        reaction: "Bronhospasm",
        severity: "severe",
        onset: "2017-02-01",
        source: "physician",
        confirmed: true,
        notes: "Criză de astm la ibuprofen și aspirină. Se folosește doar paracetamol.",
      },
      {
        text: "Polen de graminee",
        type: "environmental",
        code: "alg.polen",
        reaction: "Rinoconjunctivită",
        severity: "mild",
        onset: null,
        source: "patient_declared",
        confirmed: true,
        notes: "Aprilie-iunie.",
      },
    ],
    history: [
      { category: "personal_pathological", description: "Astm bronșic din copilărie", icd10: "J45.9", onset: "2006-01-01" },
      { category: "personal_pathological", description: "Rinită alergică la polen de graminee", icd10: "J30.1", onset: "2010-01-01" },
      { category: "risk_factor", description: "Nefumătoare; locuiește cu o pisică", icd10: null, onset: null },
    ],
    meds: [
      { name: "Symbicort Turbuhaler 160/4,5 mcg", dci: "Budesonidum + Formoterolum", dose: "1 inhalație", freq: "de 2 ori pe zi", from: "2026-04-27" },
      { name: "Ventolin inhaler 100 mcg/doză", dci: "Salbutamolum", dose: "2 pufuri", freq: "la nevoie", from: "2015-01-01" },
      { name: "Aerius 5 mg", dci: "Desloratadinum", dose: "5 mg", freq: "1 comprimat pe zi, aprilie-iunie", from: "2026-04-27" },
    ],
    supplements: [],
    visits: [
      {
        date: "2026-04-27T14:00",
        reason: "Tuse nocturnă și wheezing, folosește Ventolin zilnic",
        note: {
          motiv: "De 3 săptămâni tuse nocturnă, wheezing și Ventolin folosit zilnic, uneori și noaptea. Strănut și rinoree apoasă.",
          cronice: "Astm bronșic — necontrolat în sezonul polenic.",
          examen: "Raluri sibilante expiratorii difuze. SpO2 96%. Rinoree apoasă, mucoasă nazală palidă.",
          investigatii: "Peak-flow 340 L/min (78% din cel mai bun personal).",
          plan: "Treaptă terapeutică superioară: budesonid/formoterol 160/4,5 mcg, câte o inhalație de 2 ori pe zi. Desloratadină 5 mg pe zi în sezon. Tehnica inhalatorie verificată.",
          urmarire: "Control la 4 săptămâni; la criză care nu cedează la Ventolin — UPU.",
        },
        vitals: { sys: 112, dia: 70, hr: 92, weight: 57, height: 167, spo2: 96, temp: 36.7 },
        diagnoses: [
          { code: "J45.9", rank: "principal", certainty: "confirmed" },
          { code: "J30.1", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [
          { name: "Symbicort Turbuhaler 160/4,5 mcg", dci: "Budesonidum + Formoterolum", dose: "1 inhalație", freq: "de 2 ori pe zi", days: 30 },
          { name: "Aerius 5 mg", dci: "Desloratadinum", dose: "5 mg", freq: "1 comprimat pe zi", days: 30 },
        ],
        rxKind: "simple",
        controlInDays: 28,
        durationMin: 20,
      },
      {
        date: "2026-08-24T13:40",
        reason: "Control astm",
        note: {
          motiv: "Control. Fără simptome nocturne de 2 luni, Ventolin de 1-2 ori pe lună.",
          cronice: "Astm bronșic — controlat.",
          examen: "Murmur vezicular fiziologic, fără raluri. SpO2 99%.",
          investigatii: "Peak-flow 430 L/min (98%).",
          plan: "Se continuă Symbicort 1 inhalație de 2 ori pe zi; reducerea treptei se discută la următorul control.",
          urmarire: "Control la 3 luni; vaccinare antigripală în toamnă.",
        },
        vitals: { sys: 110, dia: 70, hr: 74, weight: 57.5, height: 167, spo2: 99, temp: 36.5 },
        diagnoses: [{ code: "J45.9", rank: "principal", certainty: "confirmed" }],
        rx: [{ name: "Symbicort Turbuhaler 160/4,5 mcg", dci: "Budesonidum + Formoterolum", dose: "1 inhalație", freq: "de 2 ori pe zi", days: 90 }],
        rxKind: "simple",
        controlInDays: 90,
        durationMin: 20,
      },
    ],
    labs: [
      {
        collected: "2026-04-28",
        lab: "Synevo România",
        results: [
          ["IgE totale", "386", "UI/mL", "< 100"],
          ["Eozinofile", "6,8", "%", "1 - 4"],
          ["Hemoglobină", "13,4", "g/dL", "12,0 - 15,5"],
        ],
      },
    ],
    issued: [
      { name: "Plan de acțiune în astm 27.04.2026.pdf", at: "2026-04-27T14:20", visit: 0 },
      { name: "Spirometrie 29.04.2026.pdf", at: "2026-04-29T10:00", kind: "imaging" },
    ],
    summary: {
      text: "La controlul din 24 august 2026 astmul este bine controlat. Continuați Symbicort o inhalație dimineața și seara. Nu luați aspirină sau ibuprofen; pentru dureri folosiți paracetamol. Faceți vaccinul antigripal în toamnă.",
      at: "2026-08-24T14:00",
    },
  },

  // ---------------------------------------------------------------------------
  // f09 · 79-year-old retired railway worker, lives with his wife:
  // hypertension, BPH, knee osteoarthritis; a urinary infection in February.
  {
    key: "f09",
    physician: "doctor",
    firstName: "Constantin",
    familyName: "Avram",
    sex: "M",
    dob: "1947-02-03",
    cnas: "insured",
    idDoc: "CJ 091377",
    address: "Str. Clinicilor nr. 9, ap. 2",
    city: "Cluj-Napoca",
    county: "Cluj",
    postcode: "400006",
    familyDoctor: "Dr. Ioana Marin",
    internalCode: "MF-00412",
    insurance: { house: "CJ", category: "pensionar", validFrom: "2026-01-01", validTo: "2026-12-31", exemption: "pensionar cu venituri sub plafon" },
    allergies: [
      {
        text: "Sulfametoxazol + trimetoprim (Biseptol)",
        type: "medication",
        code: "alg.sulfonamide",
        reaction: "Erupție cutanată pruriginoasă",
        severity: "moderate",
        onset: "2015-01-01",
        source: "physician",
        confirmed: true,
        notes: "",
      },
    ],
    history: [
      { category: "personal_pathological", description: "Hipertensiune arterială esențială din 2001", icd10: "I10", onset: "2001-01-01", itemCode: "cond.htn" },
      { category: "personal_pathological", description: "Hiperplazie benignă de prostată", icd10: "N40", onset: "2014-01-01" },
      { category: "personal_pathological", description: "Gonartroză bilaterală", icd10: "M17.9", onset: "2018-01-01" },
      { category: "personal_pathological", description: "Infecție urinară joasă (februarie 2026), vindecată", icd10: "N39.0", onset: "2026-02-16", resolved: "2026-02-27", originVisit: 0 },
      { category: "surgical", description: "Colecistectomie (1995)", icd10: null, onset: "1995-01-01" },
      { category: "immunisation", description: "Vaccin antigripal anual; vaccin pneumococic (2023)", icd10: null, onset: "2025-10-13", itemCode: "vac.gripal" },
    ],
    meds: [
      { name: "Amlodipină 10 mg", dci: "Amlodipinum", dose: "10 mg", freq: "1 comprimat dimineața", from: "2015-05-01" },
      { name: "Lisinopril 10 mg", dci: "Lisinoprilum", dose: "10 mg", freq: "1 comprimat dimineața", from: "2001-03-01" },
      { name: "Omnic 0,4 mg", dci: "Tamsulosinum", dose: "0,4 mg", freq: "1 capsulă seara", from: "2014-03-01" },
      { name: "Paracetamol 500 mg", dci: "Paracetamolum", dose: "500-1000 mg", freq: "la durere, maximum 3 g pe zi", from: "2018-01-01" },
    ],
    supplements: [{ text: "Colagen + vitamina C", dose: "1 plic pe zi", from: "2025-09-01", recordedAt: "2026-06-08T09:30" }],
    visits: [
      {
        date: "2026-02-16T09:00",
        reason: "Usturimi la urinare, micțiuni frecvente",
        note: {
          motiv: "Disurie, polakiurie și urgență micțională de 3 zile. Fără febră, fără dureri lombare.",
          cronice: "HTA esențială, hiperplazie benignă de prostată, gonartroză.",
          examen: "Abdomen suplu, sensibil suprapubian. Giordano negativ bilateral. Afebril.",
          investigatii: "Sumar de urină (bandeletă): leucocite +++, nitriți pozitivi.",
          investigatiiRecomandate: "Urocultură cu antibiogramă.",
          plan: "Nitrofurantoină 100 mg de 2 ori pe zi, 7 zile (alergie la Biseptol). Hidratare 2 litri pe zi.",
          urmarire: "Urocultură de control la 7 zile după terminarea tratamentului.",
        },
        vitals: { sys: 146, dia: 82, hr: 78, weight: 76, height: 170, spo2: 96, temp: 36.9 },
        diagnoses: [
          { code: "N39.0", rank: "principal", certainty: "confirmed" },
          { code: "N40", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [{ name: "Nitrofurantoin 100 mg", dci: "Nitrofurantoinum", dose: "100 mg", freq: "1 capsulă de 2 ori pe zi", days: 7 }],
        controlInDays: 14,
        durationMin: 20,
      },
      {
        date: "2026-06-08T09:20",
        reason: "Control boli cronice, reînnoire rețetă",
        note: {
          motiv: "Control trimestrial. Dureri de genunchi la mers mai mult de 500 m. Fără acuze urinare.",
          cronice: "HTA esențială — controlată. HBP — simptome stabile sub tamsulosin. Gonartroză bilaterală.",
          examen: "TA 138/80 mmHg. Crepitații la mobilizarea genunchilor, fără revărsat articular.",
          context: "Locuiește cu soția, autonom; urcă greu cele 3 etaje (fără lift).",
          plan: "Se continuă tratamentul. Paracetamol la durere; kinetoterapie pentru genunchi.",
          urmarire: "Control peste 3 luni.",
        },
        vitals: { sys: 138, dia: 80, hr: 72, weight: 75.5, height: 170, spo2: 96, temp: 36.5 },
        diagnoses: [
          { code: "I10", rank: "principal", certainty: "confirmed" },
          { code: "M17.9", rank: "secondary", certainty: "confirmed" },
          { code: "N40", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [
          { name: "Amlodipină 10 mg", dci: "Amlodipinum", dose: "10 mg", freq: "1 comprimat dimineața", days: 90 },
          { name: "Lisinopril 10 mg", dci: "Lisinoprilum", dose: "10 mg", freq: "1 comprimat dimineața", days: 90 },
          { name: "Omnic 0,4 mg", dci: "Tamsulosinum", dose: "0,4 mg", freq: "1 capsulă seara", days: 90 },
        ],
        controlInDays: 90,
        durationMin: 20,
      },
    ],
    labs: [
      {
        collected: "2026-02-17",
        lab: "Synevo România",
        doc: "Urocultură Synevo 17.02.2026.pdf",
        results: [
          ["Urocultură", "E. coli > 10⁵ UFC/mL, sensibil la nitrofurantoină", "", "steril"],
          ["Creatinină serică", "1,18", "mg/dL", "0,70 - 1,20"],
        ],
      },
      {
        collected: "2026-06-02",
        lab: "Synevo România",
        results: [
          ["Creatinină serică", "1,15", "mg/dL", "0,70 - 1,20"],
          ["Potasiu seric", "4,8", "mmol/L", "3,5 - 5,1"],
          ["PSA total", "3,6", "ng/mL", "< 4,0"],
          ["Hemoglobină", "13,6", "g/dL", "13,0 - 17,0"],
        ],
      },
    ],
    issued: [{ name: "Recomandare kinetoterapie 08.06.2026.pdf", at: "2026-06-08T09:40", visit: 1 }],
    summary: {
      text: "La controlul din 8 iunie 2026 tensiunea a fost 138 cu 80. Continuați Amlodipină, Lisinopril și Omnic. Pentru genunchi luați paracetamol la nevoie și faceți kinetoterapia recomandată.",
      at: "2026-06-08T09:45",
    },
  },

  // ---------------------------------------------------------------------------
  // f10 · 40-year-old HR specialist, preventive check-up: overweight, low
  // vitamin D. Her CNP ends in 0 — the CNAS simulator answers with a fault.
  {
    key: "f10",
    physician: "doctor",
    firstName: "Daniela",
    familyName: "Pavel",
    sex: "F",
    dob: "1986-02-26",
    cnas: "error",
    idDoc: "CJ 683015",
    address: "Str. Albac nr. 15, ap. 4",
    city: "Cluj-Napoca",
    county: "Cluj",
    postcode: "400459",
    familyDoctor: "Dr. Ioana Marin",
    internalCode: "MF-02384",
    insurance: { house: "CJ", category: "salariat", validFrom: "2026-01-01", validTo: "2026-12-31" },
    allergies: [],
    history: [
      { category: "family", description: "Tatăl — diabet zaharat tip 2; mama — cancer mamar la 58 de ani", icd10: null, onset: null },
      { category: "personal_physiological", description: "G1P1, naștere naturală 2016", icd10: null, onset: "2016-03-01" },
      { category: "risk_factor", description: "Sedentarism, birou 9 ore pe zi", icd10: null, onset: null, itemCode: "rf.sedentarism" },
    ],
    meds: [],
    supplements: [{ text: "Vitamina D3 2000 UI", dose: "1 capsulă pe zi", from: "2026-09-21", recordedAt: "2026-09-21T15:30" }],
    visits: [
      {
        date: "2026-09-21T15:20",
        reason: "Control preventiv, analize de rutină",
        note: {
          motiv: "Control preventiv; dorește analize de rutină. Oboseală ușoară în ultimele luni.",
          examen: "Stare generală bună. TA 124/80 mmHg. Circumferință abdominală 92 cm. Sâni fără formațiuni palpabile.",
          investigatii: "Analize din 16.09.2026: vitamina D 17 ng/mL, glicemie 98 mg/dL, LDL 126 mg/dL, TSH normal.",
          investigatiiRecomandate: "Mamografie (antecedent familial de cancer mamar); test Babeș-Papanicolau.",
          screening: ["tensiune", "glicemie", "colesterol", "cancer_san", "cancer_col"],
          plan: "Vitamina D3 2000 UI pe zi. Dietă hipocalorică, 150 de minute de activitate fizică pe săptămână.",
          urmarire: "Vitamina D și profil lipidic la 3 luni; rezultatul mamografiei.",
        },
        vitals: { sys: 124, dia: 80, hr: 78, weight: 79, height: 164, spo2: 99, temp: 36.6 },
        diagnoses: [
          { code: "Z00.0", rank: "principal", certainty: "confirmed" },
          { code: "E66.9", rank: "secondary", certainty: "confirmed" },
          { code: "E55.9", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [{ name: "Vigantol 2000 UI", dci: "Colecalciferolum", dose: "2000 UI", freq: "1 capsulă pe zi", days: 90 }],
        rxKind: "simple",
        controlInDays: 90,
        durationMin: 20,
      },
    ],
    labs: [
      {
        collected: "2026-09-16",
        lab: "MedLife",
        doc: "Buletin analize MedLife 16.09.2026.pdf",
        results: [
          ["25-OH vitamina D", "17", "ng/mL", "30 - 100"],
          ["Glicemie à jeun", "98", "mg/dL", "70 - 99"],
          ["Colesterol total", "214", "mg/dL", LIPIDS.ct],
          ["LDL colesterol", "126", "mg/dL", LIPIDS.ldl],
          ["HDL colesterol", "52", "mg/dL", "> 50"],
          ["Trigliceride", "180", "mg/dL", LIPIDS.tg],
          ["TSH", "2,6", "mUI/L", "0,27 - 4,20"],
          ["Hemoglobină", "12,8", "g/dL", "12,0 - 15,5"],
          ["Feritină", "24", "ng/mL", "15 - 150"],
        ],
      },
    ],
    issued: [{ name: "Recomandare mamografie 21.09.2026.pdf", at: "2026-09-21T15:45", visit: 0 }],
    summary: {
      text: "La controlul din 21 septembrie 2026 vitamina D a fost scăzută: luați Vigantol 2000 UI zilnic. Vă recomand mamografie și testul Babeș-Papanicolau, plus mișcare 150 de minute pe săptămână. Repetăm analizele peste 3 luni.",
      at: "2026-09-21T15:50",
    },
  },
];

