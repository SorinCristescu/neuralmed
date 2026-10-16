// Clinical stories for seed-patient-record.ts, keyed by the patient's full
// name. Each is ONE patient followed over time — the lab values, doses and
// diagnoses move together, because a demo record whose numbers contradict
// each other is worse than an empty one. All are cardiology stories: the seed
// writes visits with specialty_code 'cardiologie' (Cabinet Dr. House).
//
// Visit dates carry the Bucharest offset of their day (+03:00 EEST from the
// last Sunday of March to the last Sunday of October, +02:00 EET otherwise).
// Every ICD-10 code must exist in tier1.icd10_codes (I48.0 does not — use I48).

export type Visit = {
  date: string;
  reason: string;
  fields: {
    motiv_prezentare: string;
    tensiune_arteriala: number;
    diagnostic: string;
    tratament: string;
    observatii: string;
  };
  icd10: string[];
  vitals: { sys: number; dia: number; hr: number; weight: number; height: number; spo2: number; temp: number };
  diagnoses: { code: string; rank: "principal" | "secondary"; certainty: "confirmed" | "suspected" }[];
  rx: { name: string; dci: string; dose: string; freq: string; days: number }[];
};

export type Profile = {
  demographics: {
    sex: "M" | "F";
    /** Only fills an empty column — an existing birth date / CNP is kept. */
    dob?: string;
    cnp?: string;
    idDoc: string;
    address: string;
    city: string;
    county: string;
    postcode: string;
  };
  familyDoctor: string;
  internalCode: string;
  insurance: { house: string; category: string; validFrom: string };
  allergies: {
    text: string;
    type: "medication" | "substance" | "food" | "environmental" | "other";
    reaction: string;
    severity: "mild" | "moderate" | "severe" | "anaphylaxis";
    onset: string | null;
    source: "physician" | "patient_declared";
    confirmed: boolean;
    notes: string;
  }[];
  history: {
    category:
      | "family"
      | "personal_pathological"
      | "personal_physiological"
      | "surgical"
      | "risk_factor"
      | "immunisation";
    description: string;
    icd10: string | null;
    onset: string | null;
  }[];
  /** Current medication list (cumulative, distinct from prescriptions). */
  meds: { name: string; dci: string; dose: string; freq: string; from: string }[];
  /** Declared by the patient — shows the "De la pacient" provenance. */
  supplement?: { text: string; dose: string; from: string; recordedAt: string };
  visits: Visit[];
  /** One panel per collection date; each becomes a lab_report document. */
  labs: { collected: string; lab: string; doc: string; results: [string, string, string, string][] }[];
  /** Documente tab; `visit` is the index into `visits`. */
  issued: { name: string; at: string; visit: number }[];
  referral?: {
    visit: number;
    recipient: string;
    body: string;
    codes: string[];
    provider: string;
    question: string;
    at: string;
  };
  certificate?: {
    visit: number;
    kind?: "attestation" | "fitness_work" | "fitness_sport" | "disability_file";
    series: string;
    number: string;
    icd10: string;
    text: string;
    at: string;
  };
  /** Portal-facing summary of the LAST visit. */
  summary: { text: string; at: string };
};

/** Romanian CNP with a valid control digit (weights 279146358279). */
function cnp(sexDigit: 1 | 2, dob: string, county: string, serial: string): string {
  const [y, m, d] = dob.split("-");
  const body = `${sexDigit}${y.slice(2)}${m}${d}${county}${serial}`;
  const w = "279146358279";
  const sum = [...body].reduce((s, c, i) => s + Number(c) * Number(w[i]), 0);
  const check = sum % 11 === 10 ? 1 : sum % 11;
  return body + check;
}

const LIPIDS_RANGES = {
  ct: "< 190",
  ldl: "< 115",
  hdl: "> 40",
  tg: "< 150",
};

export const PROFILES: Record<string, Profile> = {
  // ---------------------------------------------------------------------------
  // 42-year-old smoker, family history of infarction: stage-2 hypertension on
  // an ACE inhibitor, dyslipidaemia found on the first panel, statin added,
  // BP and LDL coming down visit by visit.
  "Alexandru Ciobanu": {
    demographics: {
      sex: "M",
      idDoc: "RX 482915",
      address: "Str. Aviator Popișteanu nr. 14, bl. 3, ap. 27",
      city: "București",
      county: "București",
      postcode: "012095",
    },
    familyDoctor: "Dr. Mihaela Georgescu",
    internalCode: "CDH-00341",
    insurance: { house: "CASMB", category: "salariat", validFrom: "2025-01-01" },
    allergies: [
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
    ],
    history: [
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
      { category: "surgical", description: "Apendicectomie clasică (2004)", icd10: null, onset: "2004-08-01" },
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
    ],
    meds: [
      { name: "Tritace 10 mg", dci: "Ramiprilum", dose: "10 mg", freq: "1 dată pe zi, dimineața", from: "2025-10-09" },
      { name: "Sortis 20 mg", dci: "Atorvastatinum", dose: "20 mg", freq: "1 dată pe zi, seara", from: "2025-10-09" },
      { name: "Aspenter 75 mg", dci: "Acidum acetylsalicylicum", dose: "75 mg", freq: "1 dată pe zi", from: "2026-02-19" },
    ],
    supplement: {
      text: "Omega 3 (ulei de pește) 1000 mg",
      dose: "1 capsulă pe zi",
      from: "2025-11-01",
      recordedAt: "2026-02-19T10:05:00+02:00",
    },
    visits: [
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
        rx: [{ name: "Ramipril Sandoz 5 mg", dci: "Ramiprilum", dose: "5 mg", freq: "1 comprimat dimineața", days: 120 }],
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
            "Se continuă Tritace 10 mg și Sortis 20 mg. Se adaugă Aspenter 75 mg pe zi (risc cardiovascular global crescut). Se recomandă monitorizare Holter 24h și ecocardiografie.",
          observatii:
            "EKG: ritm sinusal 72/min, fără modificări ischemice. Profil lipidic din 15.02.2026: LDL 108 mg/dl. Se solicită ecocardiografie pentru evaluarea masei VS și Holter EKG pentru caracterizarea palpitațiilor.",
        },
        icd10: ["I10", "E78.5", "R00.2"],
        vitals: { sys: 138, dia: 86, hr: 72, weight: 91.0, height: 178, spo2: 98, temp: 36.6 },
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
    ],
    labs: [
      {
        collected: "2025-06-14",
        lab: "Synevo România",
        doc: "Buletin analize Synevo 14.06.2025.pdf",
        results: [
          ["Colesterol total", "268", "mg/dL", LIPIDS_RANGES.ct],
          ["LDL colesterol", "182", "mg/dL", LIPIDS_RANGES.ldl],
          ["HDL colesterol", "38", "mg/dL", LIPIDS_RANGES.hdl],
          ["Trigliceride", "220", "mg/dL", LIPIDS_RANGES.tg],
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
          ["Colesterol total", "218", "mg/dL", LIPIDS_RANGES.ct],
          ["LDL colesterol", "142", "mg/dL", LIPIDS_RANGES.ldl],
          ["HDL colesterol", "41", "mg/dL", LIPIDS_RANGES.hdl],
          ["Trigliceride", "180", "mg/dL", LIPIDS_RANGES.tg],
          ["Glicemie à jeun", "98", "mg/dL", "70 - 99"],
          ["Creatinină serică", "0,92", "mg/dL", "0,70 - 1,20"],
        ],
      },
      {
        collected: "2026-02-15",
        lab: "MedLife",
        doc: "Buletin analize MedLife 15.02.2026.pdf",
        results: [
          ["Colesterol total", "186", "mg/dL", LIPIDS_RANGES.ct],
          ["LDL colesterol", "108", "mg/dL", LIPIDS_RANGES.ldl],
          ["HDL colesterol", "44", "mg/dL", LIPIDS_RANGES.hdl],
          ["Trigliceride", "150", "mg/dL", LIPIDS_RANGES.tg],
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
          ["Colesterol total", "168", "mg/dL", LIPIDS_RANGES.ct],
          ["LDL colesterol", "92", "mg/dL", LIPIDS_RANGES.ldl],
          ["HDL colesterol", "47", "mg/dL", LIPIDS_RANGES.hdl],
          ["Trigliceride", "128", "mg/dL", LIPIDS_RANGES.tg],
          ["Glicemie à jeun", "94", "mg/dL", "70 - 99"],
          ["Hemoglobină glicozilată (HbA1c)", "5,4", "%", "< 5,7"],
          ["Creatinină serică", "0,96", "mg/dL", "0,70 - 1,20"],
        ],
      },
    ],
    issued: [
      { name: "Scrisoare medicală — cardiologie 08.07.2026.pdf", at: "2026-07-08T09:45:00+03:00", visit: 3 },
      { name: "Trimitere ecocardiografie 19.02.2026.pdf", at: "2026-02-19T10:50:00+02:00", visit: 2 },
      { name: "Recomandare monitorizare Holter 24h 19.02.2026.pdf", at: "2026-02-19T10:52:00+02:00", visit: 2 },
      { name: "Adeverință medicală pentru angajator 09.10.2025.pdf", at: "2025-10-09T11:40:00+03:00", visit: 1 },
    ],
    referral: {
      visit: 2,
      recipient: "Laborator de explorări funcționale cardiovasculare",
      body: "Vă rog să efectuați ecocardiografie transtoracică la pacientul Alexandru Ciobanu, 42 de ani, cunoscut cu hipertensiune arterială esențială grad 2 sub tratament (Ramipril 10 mg, Atorvastatină 20 mg, Aspenter 75 mg). Se solicită evaluarea masei ventriculului stâng și a funcției diastolice, în contextul unei hipertensiuni cu evoluție de aproximativ 8 luni și al episoadelor recente de palpitații. EKG în ritm sinusal, fără modificări ischemice. Vă mulțumesc.",
      codes: ["I10", "R00.2"],
      provider: "Laborator explorări funcționale",
      question: "Masă VS și funcție diastolică?",
      at: "2026-02-19T10:50:00+02:00",
    },
    certificate: {
      visit: 1,
      series: "CDH",
      number: "2025-0412",
      icd10: "I10",
      text: "Pacientul se află în evidența cabinetului cu hipertensiune arterială esențială, sub tratament, cu valori tensionale în curs de control. Nu prezintă contraindicații pentru activitatea de birou.",
      at: "2025-10-09T11:40:00+03:00",
    },
    summary: {
      text: "La consultația din 8 iulie 2026, tensiunea arterială măsurată a fost 128 cu 82. Valorile de acasă din ultimele trei luni se mențin în jur de 125-130 cu 80. Analizele din 4 iulie arată colesterolul LDL la 92, sub ținta recomandată de medic. Tratamentul rămâne neschimbat: Tritace 10 mg dimineața, Sortis 20 mg seara și Aspenter 75 mg pe zi. Următorul control este programat peste 6 luni.",
      at: "2026-07-08T10:00:00+03:00",
    },
  },

  // ---------------------------------------------------------------------------
  // 60-year-old woman with long-standing hypertension; paroxysmal atrial
  // fibrillation found on a palpitations work-up, CHA2DS2-VASc 3 → apixaban,
  // rate control with bisoprolol, no recurrence on the last Holter.
  "Elena Rusu": {
    demographics: {
      sex: "F",
      idDoc: "RD 715304",
      address: "Bd. Iuliu Maniu nr. 61, bl. 12, ap. 44",
      city: "București",
      county: "București",
      postcode: "061087",
    },
    familyDoctor: "Dr. Adrian Pârvu",
    internalCode: "CDH-00412",
    insurance: { house: "CASMB", category: "pensionar", validFrom: "2025-01-01" },
    allergies: [
      {
        text: "Sulfonamide (Biseptol)",
        type: "medication",
        reaction: "Urticarie generalizată, prurit",
        severity: "moderate",
        onset: "2015-03-01",
        source: "physician",
        confirmed: true,
        notes: "Reacție la cotrimoxazol pentru infecție urinară în 2015.",
      },
    ],
    history: [
      {
        category: "family",
        description: "Mama — accident vascular cerebral ischemic la 72 de ani; fratele — fibrilație atrială",
        icd10: null,
        onset: null,
      },
      {
        category: "personal_pathological",
        description: "Hipertensiune arterială esențială din 2012",
        icd10: "I10",
        onset: "2012-05-01",
      },
      {
        category: "personal_pathological",
        description: "Fibrilație atrială paroxistică, diagnosticată în noiembrie 2025 (Holter EKG)",
        icd10: "I48",
        onset: "2025-11-20",
      },
      {
        category: "personal_physiological",
        description: "Menopauză la 51 de ani; 2 nașteri naturale",
        icd10: null,
        onset: "2017-01-01",
      },
      { category: "surgical", description: "Colecistectomie laparoscopică (2018)", icd10: null, onset: "2018-09-01" },
      {
        category: "immunisation",
        description: "Vaccinare antigripală (octombrie 2025); vaccin pneumococic (2024)",
        icd10: null,
        onset: "2025-10-15",
      },
    ],
    meds: [
      { name: "Eliquis 5 mg", dci: "Apixabanum", dose: "5 mg", freq: "de 2 ori pe zi, la 12 ore", from: "2025-11-27" },
      { name: "Concor 5 mg", dci: "Bisoprololum", dose: "5 mg", freq: "1 dată pe zi, dimineața", from: "2025-11-27" },
      { name: "Prestarium 5 mg", dci: "Perindoprilum", dose: "5 mg", freq: "1 dată pe zi, dimineața", from: "2024-03-01" },
    ],
    supplement: {
      text: "Magneziu + vitamina B6",
      dose: "1 comprimat pe zi",
      from: "2025-12-01",
      recordedAt: "2026-03-12T09:00:00+02:00",
    },
    visits: [
      {
        date: "2025-11-06T10:00:00+02:00",
        reason: "Palpitații neregulate, episodice, cu dispnee la efort",
        fields: {
          motiv_prezentare:
            "Pacientă de 59 de ani, hipertensivă cunoscută din 2012 sub Prestarium 5 mg, se prezintă pentru episoade de palpitații neregulate cu durată de 1-3 ore, de aproximativ o lună, însoțite de dispnee la efort moderat și oboseală. Fără sincopă, fără durere toracică.",
          tensiune_arteriala: 146,
          diagnostic: "Palpitații de etiologie neprecizată; hipertensiune arterială esențială",
          tratament:
            "Se continuă Prestarium 5 mg. Se indică monitorizare Holter EKG 24-48h, ecocardiografie, bilanț biologic cu TSH. Evitarea cafeinei și a alcoolului.",
          observatii:
            "EKG la consultație: ritm sinusal 88/min, fără modificări de repolarizare. Zgomote cardiace ritmice, fără sufluri. Se suspectează aritmie paroxistică — de documentat pe Holter.",
        },
        icd10: ["R00.2", "I10"],
        vitals: { sys: 146, dia: 88, hr: 88, weight: 74.0, height: 163, spo2: 97, temp: 36.6 },
        diagnoses: [
          { code: "R00.2", rank: "principal", certainty: "confirmed" },
          { code: "I10", rank: "secondary", certainty: "confirmed" },
          { code: "I48", rank: "secondary", certainty: "suspected" },
        ],
        rx: [{ name: "Prestarium 5 mg", dci: "Perindoprilum", dose: "5 mg", freq: "1 comprimat dimineața", days: 30 }],
      },
      {
        date: "2025-11-27T09:30:00+02:00",
        reason: "Rezultat Holter — fibrilație atrială paroxistică",
        fields: {
          motiv_prezentare:
            "Revine cu Holter EKG 48h: trei episoade de fibrilație atrială paroxistică, cel mai lung de 2 ore 40 de minute, AV maximă 142/min. Ecocardiografie: FEVS 60%, atriul stâng ușor dilatat (42 mm), fără valvulopatii semnificative. TSH normal.",
          tensiune_arteriala: 142,
          diagnostic: "Fibrilație atrială paroxistică, CHA2DS2-VASc 3, HAS-BLED 1; hipertensiune arterială esențială",
          tratament:
            "Se inițiază anticoagulare orală: Eliquis 5 mg de 2 ori pe zi. Concor 5 mg dimineața pentru controlul frecvenței. Se continuă Prestarium 5 mg. Educație privind semnele de sângerare.",
          observatii:
            "Funcție renală normală (creatinină 0,82 mg/dl, ClCr estimat 82 ml/min) — doza standard de apixaban. Hemoglobină 13,4 g/dl. Discuție despre strategia de control al ritmului vs. frecvenței — momentan control de frecvență. Reevaluare la 3 luni.",
        },
        icd10: ["I48", "I10"],
        vitals: { sys: 142, dia: 86, hr: 92, weight: 73.6, height: 163, spo2: 97, temp: 36.5 },
        diagnoses: [
          { code: "I48", rank: "principal", certainty: "confirmed" },
          { code: "I10", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [
          { name: "Eliquis 5 mg", dci: "Apixabanum", dose: "5 mg", freq: "1 comprimat la 12 ore", days: 90 },
          { name: "Concor 5 mg", dci: "Bisoprololum", dose: "5 mg", freq: "1 comprimat dimineața", days: 90 },
          { name: "Prestarium 5 mg", dci: "Perindoprilum", dose: "5 mg", freq: "1 comprimat dimineața", days: 90 },
        ],
      },
      {
        date: "2026-03-12T09:00:00+02:00",
        reason: "Control la 3 luni — toleranța anticoagulantului",
        fields: {
          motiv_prezentare:
            "Control programat. Un singur episod scurt de palpitații în ultimele 3 luni, sub 30 de minute. Fără sângerări, fără echimoze. Toleranță bună la Eliquis și Concor. Automăsurători TA 130-135/80 mmHg.",
          tensiune_arteriala: 132,
          diagnostic: "Fibrilație atrială paroxistică sub anticoagulare și control de frecvență; HTA controlată",
          tratament:
            "Se menține schema: Eliquis 5 mg la 12 ore, Concor 5 mg dimineața, Prestarium 5 mg dimineața. Holter de control înainte de următoarea vizită.",
          observatii:
            "EKG: ritm sinusal 64/min. Hemoleucogramă și funcție renală în limite normale. Aderență excelentă. Reevaluare la 6 luni.",
        },
        icd10: ["I48", "I10"],
        vitals: { sys: 132, dia: 80, hr: 64, weight: 72.1, height: 163, spo2: 98, temp: 36.6 },
        diagnoses: [
          { code: "I48", rank: "principal", certainty: "confirmed" },
          { code: "I10", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [
          { name: "Eliquis 5 mg", dci: "Apixabanum", dose: "5 mg", freq: "1 comprimat la 12 ore", days: 180 },
          { name: "Concor 5 mg", dci: "Bisoprololum", dose: "5 mg", freq: "1 comprimat dimineața", days: 180 },
          { name: "Prestarium 5 mg", dci: "Perindoprilum", dose: "5 mg", freq: "1 comprimat dimineața", days: 180 },
        ],
      },
      {
        date: "2026-09-10T10:30:00+03:00",
        reason: "Control semestrial — rezultat Holter de control",
        fields: {
          motiv_prezentare:
            "Control la 6 luni. Asimptomatică. Holter 24h de control: ritm sinusal, fără episoade de fibrilație atrială, AV medie 66/min. Fără evenimente hemoragice.",
          tensiune_arteriala: 128,
          diagnostic: "Fibrilație atrială paroxistică fără recurențe documentate; HTA bine controlată",
          tratament:
            "Se continuă anticoagularea pe termen lung (Eliquis 5 mg la 12 ore) — indicație menținută conform scorului CHA2DS2-VASc. Concor 5 mg și Prestarium 5 mg neschimbate.",
          observatii:
            "Funcție renală stabilă (creatinină 0,85 mg/dl). Se explică pacientei că anticoagularea nu se oprește chiar în absența simptomelor. Reevaluare la 6 luni sau la nevoie.",
        },
        icd10: ["I48", "I10"],
        vitals: { sys: 128, dia: 78, hr: 66, weight: 71.4, height: 163, spo2: 98, temp: 36.5 },
        diagnoses: [
          { code: "I48", rank: "principal", certainty: "confirmed" },
          { code: "I10", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [
          { name: "Eliquis 5 mg", dci: "Apixabanum", dose: "5 mg", freq: "1 comprimat la 12 ore", days: 180 },
          { name: "Concor 5 mg", dci: "Bisoprololum", dose: "5 mg", freq: "1 comprimat dimineața", days: 180 },
          { name: "Prestarium 5 mg", dci: "Perindoprilum", dose: "5 mg", freq: "1 comprimat dimineața", days: 180 },
        ],
      },
    ],
    labs: [
      {
        collected: "2025-11-10",
        lab: "Synevo România",
        doc: "Buletin analize Synevo 10.11.2025.pdf",
        results: [
          ["TSH", "1,8", "mUI/L", "0,27 - 4,20"],
          ["FT4", "15,2", "pmol/L", "12,0 - 22,0"],
          ["Hemoglobină", "13,4", "g/dL", "12,0 - 15,5"],
          ["Trombocite", "246", "mii/µL", "150 - 400"],
          ["Creatinină serică", "0,82", "mg/dL", "0,50 - 0,90"],
          ["Potasiu seric", "4,4", "mmol/L", "3,5 - 5,1"],
          ["Sodiu seric", "140", "mmol/L", "136 - 145"],
          ["NT-proBNP", "412", "pg/mL", "< 125"],
          ["Glicemie à jeun", "96", "mg/dL", "70 - 99"],
        ],
      },
      {
        collected: "2026-03-06",
        lab: "Synevo România",
        doc: "Buletin analize Synevo 06.03.2026.pdf",
        results: [
          ["Hemoglobină", "13,2", "g/dL", "12,0 - 15,5"],
          ["Trombocite", "238", "mii/µL", "150 - 400"],
          ["Creatinină serică", "0,84", "mg/dL", "0,50 - 0,90"],
          ["TGP (ALT)", "22", "U/L", "< 33"],
          ["NT-proBNP", "186", "pg/mL", "< 125"],
        ],
      },
      {
        collected: "2026-09-04",
        lab: "MedLife",
        doc: "Buletin analize MedLife 04.09.2026.pdf",
        results: [
          ["Hemoglobină", "13,5", "g/dL", "12,0 - 15,5"],
          ["Creatinină serică", "0,85", "mg/dL", "0,50 - 0,90"],
          ["Potasiu seric", "4,5", "mmol/L", "3,5 - 5,1"],
          ["NT-proBNP", "118", "pg/mL", "< 125"],
          ["Colesterol total", "184", "mg/dL", LIPIDS_RANGES.ct],
          ["LDL colesterol", "104", "mg/dL", LIPIDS_RANGES.ldl],
        ],
      },
    ],
    issued: [
      { name: "Scrisoare medicală — fibrilație atrială 10.09.2026.pdf", at: "2026-09-10T11:10:00+03:00", visit: 3 },
      { name: "Recomandare Holter EKG 48h 06.11.2025.pdf", at: "2025-11-06T10:35:00+02:00", visit: 0 },
      { name: "Trimitere ecocardiografie 06.11.2025.pdf", at: "2025-11-06T10:37:00+02:00", visit: 0 },
    ],
    referral: {
      visit: 0,
      recipient: "Laborator de explorări funcționale cardiovasculare",
      body: "Vă rog să efectuați ecocardiografie transtoracică la pacienta Elena Rusu, 59 de ani, hipertensivă din 2012 sub Prestarium 5 mg, cu episoade de palpitații neregulate de o lună și dispnee la efort moderat. Suspiciune de fibrilație atrială paroxistică, în curs de documentare pe Holter. Se solicită dimensiunile atriului stâng, funcția sistolică și diastolică a VS și evaluarea valvulară. Vă mulțumesc.",
      codes: ["R00.2", "I10"],
      provider: "Laborator explorări funcționale",
      question: "Dimensiune AS, FEVS, valvulopatii?",
      at: "2025-11-06T10:37:00+02:00",
    },
    summary: {
      text: "La consultația din 10 septembrie 2026, tensiunea a fost 128 cu 78, iar pulsul 66. Holterul de control nu a arătat episoade de fibrilație atrială. Tratamentul rămâne același: Eliquis 5 mg de două ori pe zi, la 12 ore, Concor 5 mg și Prestarium 5 mg dimineața. Anticoagulantul se ia în continuare chiar dacă nu aveți simptome, pentru prevenirea accidentului vascular cerebral. Următorul control este peste 6 luni.",
      at: "2026-09-10T11:15:00+03:00",
    },
  },

  // ---------------------------------------------------------------------------
  // 47-year-old woman: palpitations and fatigue → mitral valve prolapse with
  // mild regurgitation on echo, plus iron-deficiency anaemia from menorrhagia.
  // Beta-blocker for symptoms, oral iron, ferritin and Hb recovering.
  "Ioana Neagu": {
    demographics: {
      sex: "F",
      dob: "1979-03-22",
      cnp: cnp(2, "1979-03-22", "40", "214"),
      idDoc: "RT 302871",
      address: "Str. Fizicienilor nr. 9, bl. M2, ap. 18",
      city: "București",
      county: "București",
      postcode: "032614",
    },
    familyDoctor: "Dr. Carmen Iordache",
    internalCode: "CDH-00527",
    insurance: { house: "CASMB", category: "salariat", validFrom: "2025-01-01" },
    allergies: [
      {
        text: "Ibuprofen",
        type: "medication",
        reaction: "Angioedem palpebral",
        severity: "severe",
        onset: "2019-06-01",
        source: "physician",
        confirmed: true,
        notes: "Episod de angioedem după Nurofen în 2019. Se evită AINS; paracetamol tolerat.",
      },
      {
        text: "Arahide",
        type: "food",
        reaction: "Prurit oral, urticarie",
        severity: "mild",
        onset: null,
        source: "patient_declared",
        confirmed: false,
        notes: "Declarat de pacientă la chestionarul pre-consultație.",
      },
    ],
    history: [
      {
        category: "family",
        description: "Mama — prolaps de valvă mitrală; tatăl — diabet zaharat tip 2",
        icd10: null,
        onset: null,
      },
      {
        category: "personal_pathological",
        description: "Prolaps de valvă mitrală cu regurgitare mitrală ușoară (ecocardiografie aprilie 2026)",
        icd10: "I34.1",
        onset: "2026-04-14",
      },
      {
        category: "personal_pathological",
        description: "Anemie feriprivă secundară menometroragiilor, diagnosticată în martie 2026",
        icd10: "D50.9",
        onset: "2026-03-30",
      },
      {
        category: "personal_physiological",
        description: "Menometroragii din 2025 — în evidență ginecologică (fibrom uterin mic)",
        icd10: null,
        onset: "2025-06-01",
      },
      {
        category: "risk_factor",
        description: "Consum crescut de cafea (4-5 cafele pe zi), redus la 1 pe zi din aprilie 2026",
        icd10: null,
        onset: "2015-01-01",
      },
    ],
    meds: [
      { name: "Betaloc ZOK 25 mg", dci: "Metoprololum", dose: "25 mg", freq: "1 dată pe zi, dimineața", from: "2026-04-14" },
      { name: "Sorbifer Durules", dci: "Ferrosi sulfas + acidum ascorbicum", dose: "100 mg Fe", freq: "1 dată pe zi, înainte de masă", from: "2026-03-30" },
    ],
    supplement: {
      text: "Vitamina D3 2000 UI",
      dose: "1 capsulă pe zi",
      from: "2026-01-10",
      recordedAt: "2026-03-30T12:00:00+03:00",
    },
    visits: [
      {
        date: "2026-03-30T11:30:00+03:00",
        reason: "Palpitații, oboseală marcată, dispnee la urcatul scărilor",
        fields: {
          motiv_prezentare:
            "Pacientă de 47 de ani, se prezintă pentru palpitații regulate, rapide, apărute în repaus și la efort, de aproximativ 3 luni, asociate cu oboseală marcată și dispnee la 2 etaje. Menometroragii în ultimul an. Consum de 4-5 cafele pe zi.",
          tensiune_arteriala: 112,
          diagnostic: "Tahicardie sinusală; anemie, de etiologie de precizat; suflu sistolic apical",
          tratament:
            "Reducerea cafelei la maxim 1 pe zi. Se recomandă hemoleucogramă, sideremie, feritină, TSH și ecocardiografie. Sorbifer Durules 1 comprimat pe zi după confirmarea feriprivă.",
          observatii:
            "Paloare tegumentară. AV 104/min, ritmic. Suflu sistolic apical grad 2/6, click mezosistolic. Se suspectează prolaps de valvă mitrală — de confirmat ecografic. Consult ginecologic pentru menometroragii.",
        },
        icd10: ["R00.0", "D50.9"],
        vitals: { sys: 112, dia: 70, hr: 104, weight: 61.0, height: 167, spo2: 98, temp: 36.7 },
        diagnoses: [
          { code: "R00.0", rank: "principal", certainty: "confirmed" },
          { code: "D50.9", rank: "secondary", certainty: "suspected" },
          { code: "I34.1", rank: "secondary", certainty: "suspected" },
        ],
        rx: [
          {
            name: "Sorbifer Durules",
            dci: "Ferrosi sulfas + acidum ascorbicum",
            dose: "100 mg Fe",
            freq: "1 comprimat pe zi, înainte de masă",
            days: 90,
          },
        ],
      },
      {
        date: "2026-04-14T10:00:00+03:00",
        reason: "Rezultate ecocardiografie și analize",
        fields: {
          motiv_prezentare:
            "Revine cu rezultatele. Ecocardiografie: prolaps de valvă mitrală anterioară, regurgitare mitrală ușoară, FEVS 64%, cavități nedilatate. Hemoglobină 9,8 g/dl, feritină 6 ng/ml — anemie feriprivă confirmată. TSH normal. Palpitațiile persistă, deși a redus cafeaua.",
          tensiune_arteriala: 110,
          diagnostic: "Prolaps de valvă mitrală cu regurgitare mitrală ușoară; anemie feriprivă; tahicardie sinusală",
          tratament:
            "Betaloc ZOK 25 mg dimineața pentru controlul palpitațiilor. Se continuă Sorbifer Durules 1 comprimat pe zi. Fără indicație de profilaxie a endocarditei. Control ginecologic pentru sursa sângerării.",
          observatii:
            "Se explică pacientei caracterul benign al prolapsului fără regurgitare semnificativă. Control ecografic la 2-3 ani. Repetarea hemoleucogramei și feritinei la 2 luni.",
        },
        icd10: ["I34.1", "D50.9"],
        vitals: { sys: 110, dia: 68, hr: 98, weight: 61.2, height: 167, spo2: 98, temp: 36.6 },
        diagnoses: [
          { code: "I34.1", rank: "principal", certainty: "confirmed" },
          { code: "D50.9", rank: "secondary", certainty: "confirmed" },
          { code: "R00.0", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [
          { name: "Betaloc ZOK 25 mg", dci: "Metoprololum", dose: "25 mg", freq: "1 comprimat dimineața", days: 90 },
          {
            name: "Sorbifer Durules",
            dci: "Ferrosi sulfas + acidum ascorbicum",
            dose: "100 mg Fe",
            freq: "1 comprimat pe zi, înainte de masă",
            days: 90,
          },
        ],
      },
      {
        date: "2026-07-21T09:30:00+03:00",
        reason: "Control — evoluția anemiei și a palpitațiilor",
        fields: {
          motiv_prezentare:
            "Control la 3 luni. Palpitațiile s-au rărit mult, doar ocazional la efort intens. Energie mult îmbunătățită, urcă 4 etaje fără dispnee. Ginecologic: fibrom uterin mic, menstruații normalizate sub tratament hormonal.",
          tensiune_arteriala: 114,
          diagnostic: "Prolaps de valvă mitrală cu regurgitare ușoară, simptomatic controlat; anemie feriprivă în remisiune",
          tratament:
            "Se continuă Betaloc ZOK 25 mg dimineața. Sorbifer Durules încă 3 luni pentru refacerea depozitelor de fier, apoi oprire. Fără restricții de efort fizic.",
          observatii:
            "Hemoglobină 12,6 g/dl, feritină 28 ng/ml — în creștere. AV 72/min. Reevaluare la 6 luni cu hemoleucogramă și feritină.",
        },
        icd10: ["I34.1", "D50.9"],
        vitals: { sys: 114, dia: 72, hr: 72, weight: 62.0, height: 167, spo2: 99, temp: 36.6 },
        diagnoses: [
          { code: "I34.1", rank: "principal", certainty: "confirmed" },
          { code: "D50.9", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [
          { name: "Betaloc ZOK 25 mg", dci: "Metoprololum", dose: "25 mg", freq: "1 comprimat dimineața", days: 180 },
          {
            name: "Sorbifer Durules",
            dci: "Ferrosi sulfas + acidum ascorbicum",
            dose: "100 mg Fe",
            freq: "1 comprimat pe zi, înainte de masă",
            days: 90,
          },
        ],
      },
    ],
    labs: [
      {
        collected: "2026-04-02",
        lab: "Regina Maria",
        doc: "Buletin analize Regina Maria 02.04.2026.pdf",
        results: [
          ["Hemoglobină", "9,8", "g/dL", "12,0 - 15,5"],
          ["Hematocrit", "31,2", "%", "36 - 46"],
          ["VEM", "72", "fL", "80 - 98"],
          ["Feritină", "6", "ng/mL", "15 - 150"],
          ["Sideremie", "28", "µg/dL", "50 - 170"],
          ["TSH", "2,4", "mUI/L", "0,27 - 4,20"],
          ["Glicemie à jeun", "88", "mg/dL", "70 - 99"],
          ["Creatinină serică", "0,71", "mg/dL", "0,50 - 0,90"],
        ],
      },
      {
        collected: "2026-06-05",
        lab: "Regina Maria",
        doc: "Buletin analize Regina Maria 05.06.2026.pdf",
        results: [
          ["Hemoglobină", "11,4", "g/dL", "12,0 - 15,5"],
          ["VEM", "77", "fL", "80 - 98"],
          ["Feritină", "17", "ng/mL", "15 - 150"],
          ["Sideremie", "61", "µg/dL", "50 - 170"],
        ],
      },
      {
        collected: "2026-07-16",
        lab: "Regina Maria",
        doc: "Buletin analize Regina Maria 16.07.2026.pdf",
        results: [
          ["Hemoglobină", "12,6", "g/dL", "12,0 - 15,5"],
          ["Hematocrit", "38,1", "%", "36 - 46"],
          ["VEM", "82", "fL", "80 - 98"],
          ["Feritină", "28", "ng/mL", "15 - 150"],
          ["Sideremie", "84", "µg/dL", "50 - 170"],
        ],
      },
    ],
    issued: [
      { name: "Scrisoare medicală — prolaps valvă mitrală 14.04.2026.pdf", at: "2026-04-14T10:40:00+03:00", visit: 1 },
      { name: "Trimitere ecocardiografie 30.03.2026.pdf", at: "2026-03-30T12:05:00+03:00", visit: 0 },
      { name: "Trimitere consult ginecologic 30.03.2026.pdf", at: "2026-03-30T12:07:00+03:00", visit: 0 },
    ],
    referral: {
      visit: 0,
      recipient: "Ambulatoriu de specialitate — Obstetrică-Ginecologie",
      body: "Vă rog să evaluați pacienta Ioana Neagu, 47 de ani, cu menometroragii de aproximativ un an și anemie probabil feriprivă (paloare, tahicardie sinusală 104/min, dispnee la efort), în curs de confirmare biologică. Se solicită precizarea cauzei sângerării și conduita terapeutică ginecologică. Pacienta are alergie documentată la ibuprofen (angioedem). Vă mulțumesc.",
      codes: ["D50.9", "R00.0"],
      provider: "Ambulatoriu Obstetrică-Ginecologie",
      question: "Cauza menometroragiilor?",
      at: "2026-03-30T12:07:00+03:00",
    },
    certificate: {
      visit: 2,
      kind: "fitness_sport",
      series: "CDH",
      number: "2026-0688",
      icd10: "I34.1",
      text: "Pacienta se află în evidența cabinetului cu prolaps de valvă mitrală cu regurgitare ușoară, stabil sub tratament. Nu prezintă contraindicații pentru activitate fizică de intensitate moderată.",
      at: "2026-07-21T10:05:00+03:00",
    },
    summary: {
      text: "La controlul din 21 iulie 2026, pulsul a scăzut la 72, iar palpitațiile apar doar rar. Hemoglobina a crescut la 12,6 și feritina la 28, deci anemia se corectează. Continuați Betaloc ZOK 25 mg dimineața. Sorbifer se mai ia încă 3 luni, apoi se oprește. Puteți face sport fără restricții. Următorul control este peste 6 luni, cu analize de sânge.",
      at: "2026-07-21T10:10:00+03:00",
    },
  },

  // ---------------------------------------------------------------------------
  // 59-year-old diabetic man: effort angina in late 2025, coronary stent in
  // January 2026, dual antiplatelet therapy, high-intensity statin. LDL and
  // HbA1c both brought to target over the year.
  "Mihai Enache": {
    demographics: {
      sex: "M",
      idDoc: "RR 598140",
      address: "Str. Ion Creangă nr. 22",
      city: "Voluntari",
      county: "Ilfov",
      postcode: "077190",
    },
    familyDoctor: "Dr. Gabriel Stan",
    internalCode: "CDH-00289",
    insurance: { house: "CASIF", category: "salariat", validFrom: "2025-01-01" },
    allergies: [
      {
        text: "Substanță de contrast iodată",
        type: "substance",
        reaction: "Urticarie și prurit la coronarografie",
        severity: "moderate",
        onset: "2026-01-14",
        source: "physician",
        confirmed: true,
        notes: "Reacție la coronarografia din ianuarie 2026. Premedicație cu corticosteroid și antihistaminic la investigații viitoare.",
      },
    ],
    history: [
      {
        category: "family",
        description: "Tatăl — infarct miocardic la 61 de ani; mama — diabet zaharat tip 2",
        icd10: null,
        onset: null,
      },
      {
        category: "personal_pathological",
        description: "Diabet zaharat tip 2 din 2019, sub antidiabetice orale",
        icd10: "E11.9",
        onset: "2019-04-01",
      },
      {
        category: "personal_pathological",
        description: "Boală cardiacă ischemică — angină pectorală de efort; stent farmacologic pe artera descendentă anterioară (ianuarie 2026)",
        icd10: "I25.1",
        onset: "2025-12-03",
      },
      {
        category: "personal_pathological",
        description: "Hipercolesterolemie pură",
        icd10: "E78.0",
        onset: "2019-04-01",
      },
      {
        category: "surgical",
        description: "Angioplastie coronariană cu implant de stent farmacologic pe ADA (Institutul de Urgență pentru Boli Cardiovasculare, 14.01.2026)",
        icd10: "Z95.5",
        onset: "2026-01-14",
      },
      {
        category: "risk_factor",
        description: "Fost fumător (20 pachete-an), sevraj din 2015; sedentarism",
        icd10: null,
        onset: "1990-01-01",
      },
    ],
    meds: [
      { name: "Aspenter 75 mg", dci: "Acidum acetylsalicylicum", dose: "75 mg", freq: "1 dată pe zi, la prânz", from: "2025-12-03" },
      { name: "Plavix 75 mg", dci: "Clopidogrelum", dose: "75 mg", freq: "1 dată pe zi", from: "2026-01-14" },
      { name: "Crestor 20 mg", dci: "Rosuvastatinum", dose: "20 mg", freq: "1 dată pe zi, seara", from: "2025-12-03" },
      { name: "Concor 5 mg", dci: "Bisoprololum", dose: "5 mg", freq: "1 dată pe zi, dimineața", from: "2025-12-03" },
      { name: "Siofor 1000 mg", dci: "Metforminum", dose: "1000 mg", freq: "de 2 ori pe zi, la mese", from: "2019-04-01" },
      { name: "Nitromint spray", dci: "Nitroglycerinum", dose: "0,4 mg/puf", freq: "la nevoie, sublingual", from: "2025-12-03" },
    ],
    visits: [
      {
        date: "2025-12-03T09:00:00+02:00",
        reason: "Durere toracică retrosternală la efort",
        fields: {
          motiv_prezentare:
            "Pacient de 58 de ani, diabetic tip 2 din 2019, se prezintă pentru durere retrosternală constrictivă la efort (urcat 1 etaj, mers rapid), cu durată de 3-5 minute, cedând la repaus, de aproximativ 6 săptămâni. Fost fumător. Tatăl — infarct la 61 de ani.",
          tensiune_arteriala: 142,
          diagnostic: "Angină pectorală de efort, probabil stabilă; diabet zaharat tip 2; hipercolesterolemie",
          tratament:
            "Aspenter 75 mg pe zi, Crestor 20 mg seara, Concor 5 mg dimineața, Nitromint spray la nevoie. Se continuă Siofor 1000 mg x 2. Test de efort și trimitere pentru coronarografie.",
          observatii:
            "EKG în repaus: ritm sinusal 78/min, subdenivelare ST 0,5 mm V4-V6. Test de efort pozitiv la 6 METs. Se instruiește pacientul privind utilizarea nitroglicerinei și semnele de alarmă pentru sindrom coronarian acut.",
        },
        icd10: ["I20.8", "E11.9", "E78.0"],
        vitals: { sys: 142, dia: 86, hr: 78, weight: 96.0, height: 176, spo2: 97, temp: 36.6 },
        diagnoses: [
          { code: "I20.8", rank: "principal", certainty: "confirmed" },
          { code: "E11.9", rank: "secondary", certainty: "confirmed" },
          { code: "E78.0", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [
          { name: "Aspenter 75 mg", dci: "Acidum acetylsalicylicum", dose: "75 mg", freq: "1 comprimat la prânz", days: 30 },
          { name: "Crestor 20 mg", dci: "Rosuvastatinum", dose: "20 mg", freq: "1 comprimat seara", days: 30 },
          { name: "Concor 5 mg", dci: "Bisoprololum", dose: "5 mg", freq: "1 comprimat dimineața", days: 30 },
          { name: "Nitromint spray", dci: "Nitroglycerinum", dose: "0,4 mg/puf", freq: "1 puf sublingual la nevoie", days: 30 },
        ],
      },
      {
        date: "2026-02-05T10:30:00+02:00",
        reason: "Control post-angioplastie coronariană",
        fields: {
          motiv_prezentare:
            "Revine după coronarografia din 14.01.2026: stenoză 85% pe ADA proximală, tratată prin angioplastie cu stent farmacologic. Fără angină de la procedură. Reacție urticariană la substanța de contrast, rezolvată. Externat cu dublă antiagregare.",
          tensiune_arteriala: 128,
          diagnostic: "Boală cardiacă ischemică — status post angioplastie cu stent pe ADA; diabet zaharat tip 2; hipercolesterolemie",
          tratament:
            "Dublă antiagregare 12 luni: Aspenter 75 mg + Plavix 75 mg. Crestor 20 mg, Concor 5 mg, Siofor 1000 mg x 2. Program de recuperare cardiovasculară. Țintă LDL sub 55 mg/dl.",
          observatii:
            "Locul de puncție radială fără complicații. EKG: ritm sinusal 64/min, fără modificări ischemice. HbA1c 7,8% — se discută intensificarea tratamentului diabetului cu medicul diabetolog.",
        },
        icd10: ["I25.1", "Z95.5", "E11.9"],
        vitals: { sys: 128, dia: 78, hr: 64, weight: 94.2, height: 176, spo2: 98, temp: 36.5 },
        diagnoses: [
          { code: "I25.1", rank: "principal", certainty: "confirmed" },
          { code: "Z95.5", rank: "secondary", certainty: "confirmed" },
          { code: "E11.9", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [
          { name: "Aspenter 75 mg", dci: "Acidum acetylsalicylicum", dose: "75 mg", freq: "1 comprimat la prânz", days: 90 },
          { name: "Plavix 75 mg", dci: "Clopidogrelum", dose: "75 mg", freq: "1 comprimat pe zi", days: 90 },
          { name: "Crestor 20 mg", dci: "Rosuvastatinum", dose: "20 mg", freq: "1 comprimat seara", days: 90 },
          { name: "Concor 5 mg", dci: "Bisoprololum", dose: "5 mg", freq: "1 comprimat dimineața", days: 90 },
        ],
      },
      {
        date: "2026-05-14T09:30:00+03:00",
        reason: "Control la 3 luni — profil lipidic peste țintă",
        fields: {
          motiv_prezentare:
            "Control programat. Fără angină, toleranță bună la efort (mers 5 km zilnic în programul de recuperare). Fără sângerări sub dubla antiagregare. A slăbit 4 kilograme.",
          tensiune_arteriala: 124,
          diagnostic: "Boală cardiacă ischemică stabilă post-stent; hipercolesterolemie peste țintă; diabet zaharat tip 2 în ameliorare",
          tratament:
            "Crestor crescut la 40 mg seara (LDL 78 mg/dl, țintă sub 55). Se continuă Aspenter 75 mg, Plavix 75 mg, Concor 5 mg. Diabetolog: s-a adăugat Jardiance 10 mg.",
          observatii:
            "Transaminaze normale. HbA1c 7,1%. Se repetă profilul lipidic la 3 luni după creșterea dozei de statină.",
        },
        icd10: ["I25.1", "E78.0", "E11.9"],
        vitals: { sys: 124, dia: 76, hr: 62, weight: 90.1, height: 176, spo2: 98, temp: 36.6 },
        diagnoses: [
          { code: "I25.1", rank: "principal", certainty: "confirmed" },
          { code: "E78.0", rank: "secondary", certainty: "confirmed" },
          { code: "E11.9", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [
          { name: "Crestor 40 mg", dci: "Rosuvastatinum", dose: "40 mg", freq: "1 comprimat seara", days: 90 },
          { name: "Plavix 75 mg", dci: "Clopidogrelum", dose: "75 mg", freq: "1 comprimat pe zi", days: 90 },
          { name: "Aspenter 75 mg", dci: "Acidum acetylsalicylicum", dose: "75 mg", freq: "1 comprimat la prânz", days: 90 },
        ],
      },
      {
        date: "2026-08-27T10:00:00+03:00",
        reason: "Control — ținte terapeutice atinse",
        fields: {
          motiv_prezentare:
            "Control la 3 luni. Asimptomatic cardiovascular, fără angină. Activitate fizică regulată. Fără efecte adverse la Crestor 40 mg.",
          tensiune_arteriala: 122,
          diagnostic: "Boală cardiacă ischemică stabilă post-stent; dislipidemie la țintă; diabet zaharat tip 2 controlat",
          tratament:
            "Se menține schema: Aspenter 75 mg, Plavix 75 mg până în ianuarie 2027 (12 luni de la stent), Crestor 40 mg, Concor 5 mg, Siofor 1000 mg x 2, Jardiance 10 mg.",
          observatii:
            "LDL 48 mg/dl — țintă atinsă. HbA1c 6,6%. EKG fără modificări. În ianuarie 2027 se reevaluează oprirea clopidogrelului. Reevaluare la 4 luni.",
        },
        icd10: ["I25.1", "Z95.5", "E11.9"],
        vitals: { sys: 122, dia: 74, hr: 60, weight: 88.3, height: 176, spo2: 98, temp: 36.5 },
        diagnoses: [
          { code: "I25.1", rank: "principal", certainty: "confirmed" },
          { code: "Z95.5", rank: "secondary", certainty: "confirmed" },
          { code: "E11.9", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [
          { name: "Crestor 40 mg", dci: "Rosuvastatinum", dose: "40 mg", freq: "1 comprimat seara", days: 120 },
          { name: "Plavix 75 mg", dci: "Clopidogrelum", dose: "75 mg", freq: "1 comprimat pe zi", days: 120 },
          { name: "Aspenter 75 mg", dci: "Acidum acetylsalicylicum", dose: "75 mg", freq: "1 comprimat la prânz", days: 120 },
          { name: "Concor 5 mg", dci: "Bisoprololum", dose: "5 mg", freq: "1 comprimat dimineața", days: 120 },
        ],
      },
    ],
    labs: [
      {
        collected: "2025-12-05",
        lab: "Synevo România",
        doc: "Buletin analize Synevo 05.12.2025.pdf",
        results: [
          ["Colesterol total", "246", "mg/dL", LIPIDS_RANGES.ct],
          ["LDL colesterol", "164", "mg/dL", "< 55"],
          ["HDL colesterol", "36", "mg/dL", LIPIDS_RANGES.hdl],
          ["Trigliceride", "232", "mg/dL", LIPIDS_RANGES.tg],
          ["Glicemie à jeun", "164", "mg/dL", "70 - 99"],
          ["Hemoglobină glicozilată (HbA1c)", "7,9", "%", "< 7,0"],
          ["Creatinină serică", "1,04", "mg/dL", "0,70 - 1,20"],
          ["Troponină I hs", "4", "ng/L", "< 34"],
        ],
      },
      {
        collected: "2026-05-08",
        lab: "Synevo România",
        doc: "Buletin analize Synevo 08.05.2026.pdf",
        results: [
          ["Colesterol total", "152", "mg/dL", LIPIDS_RANGES.ct],
          ["LDL colesterol", "78", "mg/dL", "< 55"],
          ["HDL colesterol", "40", "mg/dL", LIPIDS_RANGES.hdl],
          ["Trigliceride", "168", "mg/dL", LIPIDS_RANGES.tg],
          ["Hemoglobină glicozilată (HbA1c)", "7,1", "%", "< 7,0"],
          ["TGP (ALT)", "29", "U/L", "< 41"],
          ["Creatinină serică", "1,01", "mg/dL", "0,70 - 1,20"],
        ],
      },
      {
        collected: "2026-08-21",
        lab: "MedLife",
        doc: "Buletin analize MedLife 21.08.2026.pdf",
        results: [
          ["Colesterol total", "124", "mg/dL", LIPIDS_RANGES.ct],
          ["LDL colesterol", "48", "mg/dL", "< 55"],
          ["HDL colesterol", "43", "mg/dL", LIPIDS_RANGES.hdl],
          ["Trigliceride", "132", "mg/dL", LIPIDS_RANGES.tg],
          ["Glicemie à jeun", "118", "mg/dL", "70 - 99"],
          ["Hemoglobină glicozilată (HbA1c)", "6,6", "%", "< 7,0"],
          ["TGP (ALT)", "33", "U/L", "< 41"],
          ["Creatinină serică", "0,99", "mg/dL", "0,70 - 1,20"],
        ],
      },
    ],
    issued: [
      { name: "Scrisoare medicală — boală coronariană 27.08.2026.pdf", at: "2026-08-27T10:40:00+03:00", visit: 3 },
      { name: "Bilet de trimitere coronarografie 03.12.2025.pdf", at: "2025-12-03T09:50:00+02:00", visit: 0 },
      { name: "Recomandare recuperare cardiovasculară 05.02.2026.pdf", at: "2026-02-05T11:10:00+02:00", visit: 1 },
    ],
    referral: {
      visit: 0,
      recipient: "Institutul de Urgență pentru Boli Cardiovasculare — Laborator de cateterism",
      body: "Vă rog să evaluați în vederea coronarografiei pacientul Mihai Enache, 58 de ani, diabetic tip 2 din 2019, fost fumător, cu istoric familial de boală coronariană precoce, care prezintă angină pectorală de efort de 6 săptămâni. EKG de repaus cu subdenivelare ST 0,5 mm V4-V6, test de efort pozitiv la 6 METs. Tratament actual: Aspenter 75 mg, Crestor 20 mg, Concor 5 mg, Siofor 1000 mg x 2. Vă mulțumesc.",
      codes: ["I20.8", "E11.9"],
      provider: "IUBCV — Laborator de cateterism",
      question: "Indicație de revascularizare?",
      at: "2025-12-03T09:50:00+02:00",
    },
    certificate: {
      visit: 1,
      series: "CDH",
      number: "2026-0103",
      icd10: "I25.1",
      text: "Pacientul este în evidența cabinetului cu boală cardiacă ischemică, status post angioplastie coronariană cu stent (14.01.2026). Se recomandă evitarea efortului fizic intens și a ridicării de greutăți peste 10 kg timp de 3 luni.",
      at: "2026-02-05T11:15:00+02:00",
    },
    summary: {
      text: "La controlul din 27 august 2026 nu ați mai avut dureri în piept. Colesterolul LDL a ajuns la 48, sub ținta de 55, iar hemoglobina glicată este 6,6. Continuați toate medicamentele, inclusiv Plavix, până în ianuarie 2027, când împlinim 12 luni de la stent și vom decide dacă îl oprim. Păstrați spray-ul Nitromint la îndemână. Următorul control este peste 4 luni.",
      at: "2026-08-27T10:45:00+03:00",
    },
  },

  // ---------------------------------------------------------------------------
  // 51-year-old obese man, snorer: resistant-looking hypertension that turns
  // out to be driven by untreated sleep apnoea and salt; left ventricular
  // hypertrophy on echo. CPAP + triple therapy + weight loss bring BP down.
  "Cristian Barbu": {
    demographics: {
      sex: "M",
      dob: "1975-09-08",
      cnp: cnp(1, "1975-09-08", "40", "357"),
      idDoc: "RK 906233",
      address: "Șos. Pantelimon nr. 255, bl. 54, ap. 102",
      city: "București",
      county: "București",
      postcode: "021659",
    },
    familyDoctor: "Dr. Mihaela Georgescu",
    internalCode: "CDH-00463",
    insurance: { house: "CASMB", category: "salariat", validFrom: "2025-01-01" },
    allergies: [
      {
        text: "Praf de casă (acarieni)",
        type: "environmental",
        reaction: "Rinită alergică perenă",
        severity: "mild",
        onset: null,
        source: "patient_declared",
        confirmed: false,
        notes: "Declarat de pacient la chestionarul pre-consultație.",
      },
    ],
    history: [
      {
        category: "family",
        description: "Ambii părinți hipertensivi; tatăl — accident vascular cerebral la 66 de ani",
        icd10: null,
        onset: null,
      },
      {
        category: "personal_pathological",
        description: "Boală cardiacă hipertensivă cu hipertrofie ventriculară stângă (ecocardiografie ianuarie 2026)",
        icd10: "I11.9",
        onset: "2026-01-20",
      },
      {
        category: "personal_pathological",
        description: "Sindrom de apnee obstructivă în somn sever (IAH 38/h, poligrafie februarie 2026) — sub CPAP",
        icd10: "G47.3",
        onset: "2026-02-18",
      },
      {
        category: "personal_pathological",
        description: "Obezitate grad II (IMC 36)",
        icd10: "E66.0",
        onset: "2015-01-01",
      },
      {
        category: "personal_pathological",
        description: "Hiperuricemie asimptomatică",
        icd10: "E79.0",
        onset: "2026-01-20",
      },
      {
        category: "risk_factor",
        description: "Consum de alcool 3-4 beri pe săptămână; alimentație hipersodată; program de lucru în ture de noapte",
        icd10: null,
        onset: "2010-01-01",
      },
    ],
    meds: [
      { name: "Micardis 80 mg", dci: "Telmisartanum", dose: "80 mg", freq: "1 dată pe zi, dimineața", from: "2026-01-20" },
      { name: "Norvasc 10 mg", dci: "Amlodipinum", dose: "10 mg", freq: "1 dată pe zi, seara", from: "2026-01-20" },
      { name: "Tertensif SR 1,5 mg", dci: "Indapamidum", dose: "1,5 mg", freq: "1 dată pe zi, dimineața", from: "2026-03-10" },
    ],
    visits: [
      {
        date: "2026-01-20T08:30:00+02:00",
        reason: "Valori tensionale mari descoperite la medicina muncii",
        fields: {
          motiv_prezentare:
            "Pacient de 50 de ani, trimis de medicina muncii pentru TA 180/110 mmHg. Cefalee matinală, somnolență diurnă excesivă, sforăit important semnalat de soție, nicturie. Lucrează în ture de noapte. Alimentație bogată în sare.",
          tensiune_arteriala: 176,
          diagnostic: "Hipertensiune arterială grad 3 cu hipertrofie ventriculară stângă; obezitate grad II; suspiciune de apnee în somn",
          tratament:
            "Micardis 80 mg dimineața, Norvasc 10 mg seara. Regim hiposodat sub 5 g sare pe zi, scădere ponderală. Trimitere pentru poligrafie respiratorie. Bilanț biologic complet.",
          observatii:
            "Circumferință abdominală 118 cm. Ecocardiografie: HVS concentrică (SIV 13 mm), FEVS 60%, disfuncție diastolică grad I. EKG: criterii Sokolow de HVS. Scor Epworth 15 — somnolență semnificativă.",
        },
        icd10: ["I11.9", "E66.0"],
        vitals: { sys: 176, dia: 108, hr: 86, weight: 112.0, height: 176, spo2: 95, temp: 36.6 },
        diagnoses: [
          { code: "I11.9", rank: "principal", certainty: "confirmed" },
          { code: "E66.0", rank: "secondary", certainty: "confirmed" },
          { code: "G47.3", rank: "secondary", certainty: "suspected" },
        ],
        rx: [
          { name: "Micardis 80 mg", dci: "Telmisartanum", dose: "80 mg", freq: "1 comprimat dimineața", days: 30 },
          { name: "Norvasc 10 mg", dci: "Amlodipinum", dose: "10 mg", freq: "1 comprimat seara", days: 30 },
        ],
      },
      {
        date: "2026-03-10T09:00:00+02:00",
        reason: "Rezultat poligrafie; TA încă peste țintă",
        fields: {
          motiv_prezentare:
            "Revine cu poligrafia respiratorie: apnee obstructivă în somn severă, IAH 38/h, desaturare minimă 78%. Automăsurători TA 150-160/95 mmHg sub tratament dublu. A slăbit 3 kilograme. A redus sarea.",
          tensiune_arteriala: 154,
          diagnostic: "Boală cardiacă hipertensivă necontrolată sub biterapie; apnee obstructivă în somn severă; obezitate grad II",
          tratament:
            "Se adaugă Tertensif SR 1,5 mg dimineața (triplă terapie). Se continuă Micardis 80 mg și Norvasc 10 mg. Inițiere CPAP prin medicul pneumolog. Evitarea alcoolului seara.",
          observatii:
            "Apneea în somn netratată este cauza probabilă a controlului tensional dificil. Acid uric 8,1 mg/dl — de urmărit sub indapamidă. Reevaluare la 3 luni după începerea CPAP.",
        },
        icd10: ["I11.9", "G47.3", "E66.0"],
        vitals: { sys: 154, dia: 96, hr: 80, weight: 109.0, height: 176, spo2: 96, temp: 36.6 },
        diagnoses: [
          { code: "I11.9", rank: "principal", certainty: "confirmed" },
          { code: "G47.3", rank: "secondary", certainty: "confirmed" },
          { code: "E66.0", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [
          { name: "Micardis 80 mg", dci: "Telmisartanum", dose: "80 mg", freq: "1 comprimat dimineața", days: 90 },
          { name: "Norvasc 10 mg", dci: "Amlodipinum", dose: "10 mg", freq: "1 comprimat seara", days: 90 },
          { name: "Tertensif SR 1,5 mg", dci: "Indapamidum", dose: "1,5 mg", freq: "1 comprimat dimineața", days: 90 },
        ],
      },
      {
        date: "2026-06-23T08:30:00+03:00",
        reason: "Control după 3 luni de CPAP",
        fields: {
          motiv_prezentare:
            "Folosește CPAP în fiecare noapte, aproximativ 6 ore. Somnolența diurnă a dispărut, nu mai are cefalee matinală. Automăsurători TA 132-138/84 mmHg. A slăbit încă 5 kilograme, a renunțat la alcool.",
          tensiune_arteriala: 136,
          diagnostic: "Boală cardiacă hipertensivă în curs de control; apnee obstructivă în somn sub CPAP; obezitate grad I",
          tratament:
            "Se menține tripla terapie: Micardis 80 mg, Norvasc 10 mg, Tertensif SR 1,5 mg. Continuă CPAP și programul de scădere ponderală (țintă 95 kg).",
          observatii:
            "Scor Epworth 6. Potasiu 4,0 mmol/l, acid uric 7,6 mg/dl — stabil. Funcție renală normală. Reevaluare la 3 luni.",
        },
        icd10: ["I11.9", "G47.3", "E66.0"],
        vitals: { sys: 136, dia: 84, hr: 74, weight: 104.0, height: 176, spo2: 97, temp: 36.5 },
        diagnoses: [
          { code: "I11.9", rank: "principal", certainty: "confirmed" },
          { code: "G47.3", rank: "secondary", certainty: "confirmed" },
          { code: "E66.0", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [
          { name: "Micardis 80 mg", dci: "Telmisartanum", dose: "80 mg", freq: "1 comprimat dimineața", days: 90 },
          { name: "Norvasc 10 mg", dci: "Amlodipinum", dose: "10 mg", freq: "1 comprimat seara", days: 90 },
          { name: "Tertensif SR 1,5 mg", dci: "Indapamidum", dose: "1,5 mg", freq: "1 comprimat dimineața", days: 90 },
        ],
      },
      {
        date: "2026-09-29T09:00:00+03:00",
        reason: "Control — TA la țintă",
        fields: {
          motiv_prezentare:
            "Control la 3 luni. Asimptomatic. Automăsurători 124-130/78-82 mmHg. Aderență bună la CPAP și la tratament. Greutate 100 kg — continuă să slăbească.",
          tensiune_arteriala: 126,
          diagnostic: "Boală cardiacă hipertensivă controlată sub triplă terapie; apnee în somn tratată",
          tratament:
            "Se menține schema terapeutică. Dacă scăderea ponderală continuă și valorile rămân sub 130/80, se va încerca reducerea Norvasc la 5 mg la vizita următoare.",
          observatii:
            "Ecocardiografie de control programată în ianuarie 2027 pentru evaluarea regresiei HVS. Reevaluare la 4 luni.",
        },
        icd10: ["I11.9", "G47.3"],
        vitals: { sys: 126, dia: 80, hr: 70, weight: 100.2, height: 176, spo2: 98, temp: 36.6 },
        diagnoses: [
          { code: "I11.9", rank: "principal", certainty: "confirmed" },
          { code: "G47.3", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [
          { name: "Micardis 80 mg", dci: "Telmisartanum", dose: "80 mg", freq: "1 comprimat dimineața", days: 120 },
          { name: "Norvasc 10 mg", dci: "Amlodipinum", dose: "10 mg", freq: "1 comprimat seara", days: 120 },
          { name: "Tertensif SR 1,5 mg", dci: "Indapamidum", dose: "1,5 mg", freq: "1 comprimat dimineața", days: 120 },
        ],
      },
    ],
    labs: [
      {
        collected: "2026-01-23",
        lab: "Synevo România",
        doc: "Buletin analize Synevo 23.01.2026.pdf",
        results: [
          ["Glicemie à jeun", "108", "mg/dL", "70 - 99"],
          ["Hemoglobină glicozilată (HbA1c)", "5,9", "%", "< 5,7"],
          ["Colesterol total", "224", "mg/dL", LIPIDS_RANGES.ct],
          ["LDL colesterol", "138", "mg/dL", LIPIDS_RANGES.ldl],
          ["Trigliceride", "246", "mg/dL", LIPIDS_RANGES.tg],
          ["Acid uric", "7,8", "mg/dL", "3,4 - 7,0"],
          ["Creatinină serică", "1,06", "mg/dL", "0,70 - 1,20"],
          ["Potasiu seric", "4,1", "mmol/L", "3,5 - 5,1"],
          ["Microalbuminurie", "42", "mg/g creatinină", "< 30"],
        ],
      },
      {
        collected: "2026-06-18",
        lab: "Synevo România",
        doc: "Buletin analize Synevo 18.06.2026.pdf",
        results: [
          ["Glicemie à jeun", "101", "mg/dL", "70 - 99"],
          ["Acid uric", "7,6", "mg/dL", "3,4 - 7,0"],
          ["Creatinină serică", "1,08", "mg/dL", "0,70 - 1,20"],
          ["Potasiu seric", "4,0", "mmol/L", "3,5 - 5,1"],
          ["Sodiu seric", "139", "mmol/L", "136 - 145"],
          ["Trigliceride", "182", "mg/dL", LIPIDS_RANGES.tg],
        ],
      },
      {
        collected: "2026-09-24",
        lab: "MedLife",
        doc: "Buletin analize MedLife 24.09.2026.pdf",
        results: [
          ["Glicemie à jeun", "96", "mg/dL", "70 - 99"],
          ["Hemoglobină glicozilată (HbA1c)", "5,6", "%", "< 5,7"],
          ["Colesterol total", "196", "mg/dL", LIPIDS_RANGES.ct],
          ["LDL colesterol", "118", "mg/dL", LIPIDS_RANGES.ldl],
          ["Trigliceride", "154", "mg/dL", LIPIDS_RANGES.tg],
          ["Acid uric", "7,1", "mg/dL", "3,4 - 7,0"],
          ["Microalbuminurie", "24", "mg/g creatinină", "< 30"],
        ],
      },
    ],
    issued: [
      { name: "Scrisoare medicală — HTA și apnee în somn 29.09.2026.pdf", at: "2026-09-29T09:40:00+03:00", visit: 3 },
      { name: "Trimitere poligrafie respiratorie 20.01.2026.pdf", at: "2026-01-20T09:15:00+02:00", visit: 0 },
      { name: "Aviz medicina muncii — apt condiționat 10.03.2026.pdf", at: "2026-03-10T09:45:00+02:00", visit: 1 },
    ],
    referral: {
      visit: 0,
      recipient: "Ambulatoriu de specialitate — Pneumologie (laborator de somnologie)",
      body: "Vă rog să efectuați poligrafie respiratorie la pacientul Cristian Barbu, 50 de ani, cu hipertensiune arterială grad 3 recent diagnosticată, hipertrofie ventriculară stângă, obezitate grad II (IMC 36), sforăit important, apnee constatate de partener și somnolență diurnă excesivă (scor Epworth 15). Lucrează în ture de noapte. Suspicionez sindrom de apnee obstructivă în somn ca factor de hipertensiune secundară. Vă mulțumesc.",
      codes: ["I11.9", "E66.0"],
      provider: "Laborator de somnologie",
      question: "Apnee obstructivă în somn? Indicație CPAP?",
      at: "2026-01-20T09:15:00+02:00",
    },
    certificate: {
      visit: 1,
      series: "CDH",
      number: "2026-0257",
      icd10: "I11.9",
      text: "Pacientul este în evidența cabinetului cu boală cardiacă hipertensivă și apnee obstructivă în somn, în curs de tratament. Se recomandă temporar evitarea turelor de noapte până la controlul valorilor tensionale și inițierea terapiei CPAP.",
      at: "2026-03-10T09:45:00+02:00",
    },
    summary: {
      text: "La controlul din 29 septembrie 2026 tensiunea a fost 126 cu 80, deci a ajuns la țintă. Aparatul CPAP și scăderea în greutate au contat foarte mult. Continuați Micardis 80 mg și Tertensif dimineața, iar Norvasc 10 mg seara. Folosiți CPAP în fiecare noapte. Dacă greutatea mai scade și tensiunea rămâne sub 130, la vizita următoare vom încerca să reducem Norvasc.",
      at: "2026-09-29T09:45:00+03:00",
    },
  },

  // ---------------------------------------------------------------------------
  // 58-year-old woman, anterior MI in 2023, heart failure with reduced EF
  // (35%) decompensated in early 2026. Guideline therapy (sacubitril/valsartan,
  // bisoprolol, spironolactone, empagliflozin) titrated; NT-proBNP falls and
  // EF recovers to 44%.
  "Ana Constantin": {
    demographics: {
      sex: "F",
      idDoc: "RX 117526",
      address: "Str. Lizeanu nr. 18, ap. 3",
      city: "București",
      county: "București",
      postcode: "020794",
    },
    familyDoctor: "Dr. Adrian Pârvu",
    internalCode: "CDH-00198",
    insurance: { house: "CASMB", category: "pensionar (boală)", validFrom: "2025-01-01" },
    allergies: [
      {
        text: "Codeină",
        type: "medication",
        reaction: "Greață intensă, vărsături",
        severity: "mild",
        onset: "2023-05-01",
        source: "physician",
        confirmed: true,
        notes: "Intoleranță documentată în timpul internării din 2023.",
      },
      {
        text: "Latex",
        type: "substance",
        reaction: "Dermatită de contact",
        severity: "mild",
        onset: null,
        source: "patient_declared",
        confirmed: false,
        notes: "Declarat de pacientă — reacție la mănuși de latex.",
      },
    ],
    history: [
      {
        category: "family",
        description: "Mama — insuficiență cardiacă; sora — hipertensiune arterială",
        icd10: null,
        onset: null,
      },
      {
        category: "personal_pathological",
        description: "Infarct miocardic acut anterior (aprilie 2023), angioplastie primară cu stent pe ADA",
        icd10: "I25.2",
        onset: "2023-04-18",
      },
      {
        category: "personal_pathological",
        description: "Insuficiență cardiacă cu fracție de ejecție redusă (FEVS 35%), decompensată în ianuarie 2026",
        icd10: "I50.0",
        onset: "2026-01-08",
      },
      {
        category: "personal_pathological",
        description: "Hipertensiune arterială esențială din 2010",
        icd10: "I10",
        onset: "2010-01-01",
      },
      {
        category: "surgical",
        description: "Angioplastie coronariană primară cu stent farmacologic pe ADA (Spitalul Clinic de Urgență, aprilie 2023)",
        icd10: "Z95.5",
        onset: "2023-04-18",
      },
      {
        category: "immunisation",
        description: "Vaccinare antigripală (octombrie 2025); vaccin pneumococic conjugat (2025); COVID-19 rapel (2024)",
        icd10: null,
        onset: "2025-10-08",
      },
    ],
    meds: [
      { name: "Entresto 97/103 mg", dci: "Sacubitrilum + valsartanum", dose: "97/103 mg", freq: "de 2 ori pe zi", from: "2026-05-19" },
      { name: "Concor 5 mg", dci: "Bisoprololum", dose: "5 mg", freq: "1 dată pe zi, dimineața", from: "2026-05-19" },
      { name: "Verospiron 25 mg", dci: "Spironolactonum", dose: "25 mg", freq: "1 dată pe zi", from: "2026-01-22" },
      { name: "Jardiance 10 mg", dci: "Empagliflozinum", dose: "10 mg", freq: "1 dată pe zi, dimineața", from: "2026-01-22" },
      { name: "Furosemid 40 mg", dci: "Furosemidum", dose: "40 mg", freq: "dimineața, la nevoie (creștere în greutate > 2 kg)", from: "2026-01-22" },
      { name: "Aspenter 75 mg", dci: "Acidum acetylsalicylicum", dose: "75 mg", freq: "1 dată pe zi", from: "2023-04-20" },
      { name: "Sortis 40 mg", dci: "Atorvastatinum", dose: "40 mg", freq: "1 dată pe zi, seara", from: "2023-04-20" },
    ],
    supplement: {
      text: "Coenzima Q10 100 mg",
      dose: "1 capsulă pe zi",
      from: "2025-09-01",
      recordedAt: "2026-01-22T10:00:00+02:00",
    },
    visits: [
      {
        date: "2026-01-22T09:30:00+02:00",
        reason: "Control post-externare — insuficiență cardiacă decompensată",
        fields: {
          motiv_prezentare:
            "Pacientă de 57 de ani, cu infarct miocardic anterior în 2023, externată pe 15.01.2026 după internare pentru insuficiență cardiacă acut decompensată (dispnee de repaus, edeme gambiere, ortopnee). Externată cu diuretic și tratament inițiat. Acum dispnee la efort mic (NYHA III).",
          tensiune_arteriala: 112,
          diagnostic: "Insuficiență cardiacă cu fracție de ejecție redusă (FEVS 35%), NYHA III; cardiopatie ischemică post-infarct anterior",
          tratament:
            "Entresto 24/26 mg de 2 ori pe zi, Concor 1,25 mg, Verospiron 25 mg, Jardiance 10 mg, Furosemid 40 mg dimineața. Se continuă Aspenter 75 mg și Sortis 40 mg. Restricție de lichide 1,5 l/zi, cântărire zilnică.",
          observatii:
            "Raluri de stază bazal bilateral, edeme gambiere ușoare. Ecocardiografie din spital: FEVS 35%, akinezie apicală și septală anterioară, IM moderată funcțională. Plan de titrare a medicației la 2-4 săptămâni.",
        },
        icd10: ["I50.0", "I25.2"],
        vitals: { sys: 112, dia: 72, hr: 88, weight: 71.5, height: 160, spo2: 94, temp: 36.5 },
        diagnoses: [
          { code: "I50.0", rank: "principal", certainty: "confirmed" },
          { code: "I25.2", rank: "secondary", certainty: "confirmed" },
          { code: "I10", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [
          { name: "Entresto 24/26 mg", dci: "Sacubitrilum + valsartanum", dose: "24/26 mg", freq: "1 comprimat de 2 ori pe zi", days: 30 },
          { name: "Concor 2,5 mg", dci: "Bisoprololum", dose: "1,25 mg", freq: "1/2 comprimat dimineața", days: 30 },
          { name: "Verospiron 25 mg", dci: "Spironolactonum", dose: "25 mg", freq: "1 comprimat pe zi", days: 30 },
          { name: "Jardiance 10 mg", dci: "Empagliflozinum", dose: "10 mg", freq: "1 comprimat dimineața", days: 30 },
          { name: "Furosemid 40 mg", dci: "Furosemidum", dose: "40 mg", freq: "1 comprimat dimineața", days: 30 },
        ],
      },
      {
        date: "2026-03-05T10:00:00+02:00",
        reason: "Titrare medicație insuficiență cardiacă",
        fields: {
          motiv_prezentare:
            "Ameliorare clinică netă: dispnee doar la efort moderat (NYHA II), fără ortopnee, edemele au dispărut. Greutate stabilă. Toleranță bună la medicație, fără amețeli. TA la domiciliu 110-118/70 mmHg.",
          tensiune_arteriala: 114,
          diagnostic: "Insuficiență cardiacă cu fracție de ejecție redusă, NYHA II, în ameliorare; cardiopatie ischemică post-infarct",
          tratament:
            "Entresto crescut la 49/51 mg de 2 ori pe zi. Concor crescut la 2,5 mg. Furosemid redus la 40 mg doar la nevoie. Se continuă Verospiron 25 mg, Jardiance 10 mg, Aspenter, Sortis.",
          observatii:
            "Potasiu 4,8 mmol/l, creatinină 1,02 mg/dl — permit titrarea. NT-proBNP 2140 pg/ml (față de 5800 la internare). Reevaluare la 6-8 săptămâni.",
        },
        icd10: ["I50.0", "I25.2"],
        vitals: { sys: 114, dia: 70, hr: 76, weight: 69.0, height: 160, spo2: 96, temp: 36.6 },
        diagnoses: [
          { code: "I50.0", rank: "principal", certainty: "confirmed" },
          { code: "I25.2", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [
          { name: "Entresto 49/51 mg", dci: "Sacubitrilum + valsartanum", dose: "49/51 mg", freq: "1 comprimat de 2 ori pe zi", days: 60 },
          { name: "Concor 2,5 mg", dci: "Bisoprololum", dose: "2,5 mg", freq: "1 comprimat dimineața", days: 60 },
          { name: "Verospiron 25 mg", dci: "Spironolactonum", dose: "25 mg", freq: "1 comprimat pe zi", days: 60 },
          { name: "Jardiance 10 mg", dci: "Empagliflozinum", dose: "10 mg", freq: "1 comprimat dimineața", days: 60 },
        ],
      },
      {
        date: "2026-05-19T09:00:00+03:00",
        reason: "Titrare la doze țintă",
        fields: {
          motiv_prezentare:
            "Stare generală bună. Merge 30 de minute zilnic fără dispnee. Fără episoade de decompensare, nu a avut nevoie de furosemid în ultima lună. TA 108-115/68 mmHg, puls 68-72/min.",
          tensiune_arteriala: 110,
          diagnostic: "Insuficiență cardiacă cu fracție de ejecție redusă, NYHA I-II, stabilă sub tratament optim",
          tratament:
            "Entresto crescut la doza țintă 97/103 mg de 2 ori pe zi. Concor crescut la 5 mg. Se continuă Verospiron 25 mg, Jardiance 10 mg, Aspenter 75 mg, Sortis 40 mg. Furosemid doar la creștere în greutate peste 2 kg.",
          observatii:
            "Potasiu 4,9 mmol/l, creatinină 1,05 mg/dl. Ecocardiografie de control programată la 3 luni de la doza țintă — se evaluează indicația de defibrilator implantabil dacă FEVS rămâne sub 35%.",
        },
        icd10: ["I50.0", "I25.2"],
        vitals: { sys: 110, dia: 68, hr: 70, weight: 68.2, height: 160, spo2: 97, temp: 36.5 },
        diagnoses: [
          { code: "I50.0", rank: "principal", certainty: "confirmed" },
          { code: "I25.2", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [
          { name: "Entresto 97/103 mg", dci: "Sacubitrilum + valsartanum", dose: "97/103 mg", freq: "1 comprimat de 2 ori pe zi", days: 90 },
          { name: "Concor 5 mg", dci: "Bisoprololum", dose: "5 mg", freq: "1 comprimat dimineața", days: 90 },
          { name: "Verospiron 25 mg", dci: "Spironolactonum", dose: "25 mg", freq: "1 comprimat pe zi", days: 90 },
          { name: "Jardiance 10 mg", dci: "Empagliflozinum", dose: "10 mg", freq: "1 comprimat dimineața", days: 90 },
        ],
      },
      {
        date: "2026-09-02T10:30:00+03:00",
        reason: "Rezultat ecocardiografie de control — FEVS ameliorată",
        fields: {
          motiv_prezentare:
            "Control cu ecocardiografie: FEVS 44% (față de 35%), IM ușoară, fără tromb apical. Asimptomatică la eforturile obișnuite (NYHA I). Greutate stabilă. Fără reinternări.",
          tensiune_arteriala: 112,
          diagnostic: "Insuficiență cardiacă cu fracție de ejecție ușor redusă, ameliorată (FEVS 44%), NYHA I; cardiopatie ischemică post-infarct",
          tratament:
            "Se menține tratamentul la doze țintă: Entresto 97/103 mg x 2, Concor 5 mg, Verospiron 25 mg, Jardiance 10 mg, Aspenter 75 mg, Sortis 40 mg. Fără indicație de defibrilator implantabil.",
          observatii:
            "NT-proBNP 420 pg/ml. Funcție renală și potasiu stabile. Tratamentul nu se reduce în ciuda ameliorării FEVS. Reevaluare la 4 luni.",
        },
        icd10: ["I50.0", "I25.2"],
        vitals: { sys: 112, dia: 70, hr: 66, weight: 67.8, height: 160, spo2: 98, temp: 36.6 },
        diagnoses: [
          { code: "I50.0", rank: "principal", certainty: "confirmed" },
          { code: "I25.2", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [
          { name: "Entresto 97/103 mg", dci: "Sacubitrilum + valsartanum", dose: "97/103 mg", freq: "1 comprimat de 2 ori pe zi", days: 120 },
          { name: "Concor 5 mg", dci: "Bisoprololum", dose: "5 mg", freq: "1 comprimat dimineața", days: 120 },
          { name: "Verospiron 25 mg", dci: "Spironolactonum", dose: "25 mg", freq: "1 comprimat pe zi", days: 120 },
          { name: "Jardiance 10 mg", dci: "Empagliflozinum", dose: "10 mg", freq: "1 comprimat dimineața", days: 120 },
        ],
      },
    ],
    labs: [
      {
        collected: "2026-01-20",
        lab: "Synevo România",
        doc: "Buletin analize Synevo 20.01.2026.pdf",
        results: [
          ["NT-proBNP", "3920", "pg/mL", "< 125"],
          ["Creatinină serică", "1,08", "mg/dL", "0,50 - 0,90"],
          ["Potasiu seric", "4,3", "mmol/L", "3,5 - 5,1"],
          ["Sodiu seric", "136", "mmol/L", "136 - 145"],
          ["Hemoglobină", "12,1", "g/dL", "12,0 - 15,5"],
          ["Feritină", "64", "ng/mL", "15 - 150"],
          ["Glicemie à jeun", "104", "mg/dL", "70 - 99"],
          ["LDL colesterol", "68", "mg/dL", "< 55"],
        ],
      },
      {
        collected: "2026-03-02",
        lab: "Synevo România",
        doc: "Buletin analize Synevo 02.03.2026.pdf",
        results: [
          ["NT-proBNP", "2140", "pg/mL", "< 125"],
          ["Creatinină serică", "1,02", "mg/dL", "0,50 - 0,90"],
          ["Potasiu seric", "4,8", "mmol/L", "3,5 - 5,1"],
          ["Sodiu seric", "138", "mmol/L", "136 - 145"],
        ],
      },
      {
        collected: "2026-05-15",
        lab: "MedLife",
        doc: "Buletin analize MedLife 15.05.2026.pdf",
        results: [
          ["NT-proBNP", "980", "pg/mL", "< 125"],
          ["Creatinină serică", "1,05", "mg/dL", "0,50 - 0,90"],
          ["Potasiu seric", "4,9", "mmol/L", "3,5 - 5,1"],
          ["Sodiu seric", "139", "mmol/L", "136 - 145"],
          ["Hemoglobină", "12,8", "g/dL", "12,0 - 15,5"],
        ],
      },
      {
        collected: "2026-08-28",
        lab: "MedLife",
        doc: "Buletin analize MedLife 28.08.2026.pdf",
        results: [
          ["NT-proBNP", "420", "pg/mL", "< 125"],
          ["Creatinină serică", "0,98", "mg/dL", "0,50 - 0,90"],
          ["Potasiu seric", "4,7", "mmol/L", "3,5 - 5,1"],
          ["Hemoglobină", "13,1", "g/dL", "12,0 - 15,5"],
          ["LDL colesterol", "52", "mg/dL", "< 55"],
        ],
      },
    ],
    issued: [
      { name: "Scrisoare medicală — insuficiență cardiacă 02.09.2026.pdf", at: "2026-09-02T11:15:00+03:00", visit: 3 },
      { name: "Trimitere ecocardiografie de control 19.05.2026.pdf", at: "2026-05-19T09:40:00+03:00", visit: 2 },
      { name: "Plan de autoîngrijire insuficiență cardiacă 22.01.2026.pdf", at: "2026-01-22T10:20:00+02:00", visit: 0 },
      { name: "Recomandare dosar handicap — cardiologie 05.03.2026.pdf", at: "2026-03-05T10:45:00+02:00", visit: 1 },
    ],
    referral: {
      visit: 2,
      recipient: "Laborator de explorări funcționale cardiovasculare",
      body: "Vă rog să efectuați ecocardiografie transtoracică de control la pacienta Ana Constantin, 58 de ani, cu infarct miocardic anterior în 2023 și insuficiență cardiacă cu FEVS 35% decompensată în ianuarie 2026, aflată acum sub tratament la doze țintă (Entresto 97/103 mg x 2, Concor 5 mg, Verospiron 25 mg, Jardiance 10 mg). Se solicită reevaluarea FEVS (indicație de defibrilator implantabil dacă rămâne sub 35%), a regurgitării mitrale și excluderea trombului apical. Vă mulțumesc.",
      codes: ["I50.0", "I25.2"],
      provider: "Laborator explorări funcționale",
      question: "FEVS după 3 luni de tratament optim? Indicație DAI?",
      at: "2026-05-19T09:40:00+03:00",
    },
    certificate: {
      visit: 1,
      kind: "disability_file",
      series: "CDH",
      number: "2026-0219",
      icd10: "I50.0",
      text: "Pacienta se află în evidența cabinetului cu insuficiență cardiacă cu fracție de ejecție redusă (FEVS 35%), post-infarct miocardic anterior, clasa NYHA II sub tratament. Se eliberează pentru completarea dosarului de evaluare a gradului de handicap.",
      at: "2026-03-05T10:45:00+02:00",
    },
    summary: {
      text: "Ecocardiografia din septembrie 2026 arată că inima pompează mai bine: fracția de ejecție a crescut de la 35 la 44 la sută. NT-proBNP, analiza care arată efortul inimii, a scăzut de la aproape 4000 la 420. Nu este nevoie de defibrilator. Este foarte important să nu reduceți medicamentele, chiar dacă vă simțiți bine. Cântăriți-vă în fiecare dimineață și luați Furosemid doar dacă ați crescut peste 2 kg. Următorul control este peste 4 luni.",
      at: "2026-09-02T11:20:00+03:00",
    },
  },
};
