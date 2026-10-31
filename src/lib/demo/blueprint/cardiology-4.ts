import type { AuthoredProfile } from "@/lib/demo/blueprint/types";

// The AI-scribe cardiology patients c24–c27 (docs/plans/
// scrib-audio-cardiologie.md), Dr. Ana Pop. Each has an appointment TODAY
// whose recorded consultation is scripts/demo/consultations/05–08. The chart
// holds what the cabinet knew BEFORE the visit; what the patient says for the
// first time (a new allergy, a stopped drug, an herbal tea) is left out so
// the scribe has something to find. Appended after c01–c23 / f01–f27 so the
// earlier patients keep their phones and CNPs.

const LIPIDS = { ct: "< 190", ldl: "< 115", hdl: "> 40", tg: "< 150" };

export const CARDIOLOGY_PROFILES_4: AuthoredProfile[] = [
  // ---------------------------------------------------------------------------
  // c24 · SCRIBE (05-cardiologie-angina.md). 58-year-old accountant, sent by
  // his family doctor for chest pain on exertion. First cardiology visit, so
  // no consultation of ours: only the referral, his drugs and last week's
  // labs. The conversation adds the rest (family history, contrast allergy,
  // kidney stone, knee, ibuprofen, self-started aspirin, snoring).
  {
    key: "c24",
    physician: "owner",
    firstName: "Mihai",
    familyName: "Ionescu",
    sex: "M",
    dob: "1968-04-19",
    cnas: "insured",
    idDoc: "CJ 512874",
    address: "Str. Fabricii nr. 14, bl. 3, ap. 11",
    city: "Cluj-Napoca",
    county: "Cluj",
    postcode: "400632",
    familyDoctor: "Dr. Adrian Popescu",
    internalCode: "CAP-02424",
    riskFactors: ["hta", "diabet", "dislipidemie"],
    insurance: { house: "CJ", category: "salariat", validFrom: "2026-01-01", validTo: "2026-12-31" },
    allergies: [],
    history: [
      { category: "personal_pathological", description: "Hipertensiune arterială esențială din 2014, urmărită de medicul de familie", icd10: "I10", onset: "2014-01-01", itemCode: "cond.htn" },
      { category: "personal_pathological", description: "Diabet zaharat tip 2 din 2019, urmărit de diabetolog, sub metformin", icd10: "E11.9", onset: "2019-03-01", itemCode: "cond.dm2" },
      { category: "personal_pathological", description: "Dislipidemie mixtă din 2019, sub statină", icd10: "E78.2", onset: "2019-03-01", itemCode: "cond.dislipidemie" },
    ],
    meds: [
      { name: "Candesartan 16 mg", dci: "Candesartanum cilexetil", dose: "16 mg", freq: "1 comprimat dimineața", from: "2022-05-01", external: true },
      { name: "Amlodipină 5 mg", dci: "Amlodipinum", dose: "5 mg", freq: "1 comprimat dimineața", from: "2023-11-01", external: true },
      { name: "Metformin 1000 mg", dci: "Metforminum", dose: "1000 mg", freq: "1 comprimat la 12 ore, la mese", from: "2019-04-01", external: true },
      { name: "Atorvastatină 20 mg", dci: "Atorvastatinum", dose: "20 mg", freq: "1 comprimat seara", from: "2019-04-01", external: true },
    ],
    supplements: [],
    visits: [],
    labs: [
      {
        collected: "2026-09-28",
        lab: "Bioclinica",
        doc: "Buletin analize Bioclinica 28.09.2026.pdf",
        results: [
          ["Colesterol total", "238", "mg/dL", LIPIDS.ct],
          ["LDL colesterol", "156", "mg/dL", LIPIDS.ldl],
          ["HDL colesterol", "38", "mg/dL", LIPIDS.hdl],
          ["Trigliceride", "220", "mg/dL", LIPIDS.tg],
          ["Glicemie à jeun", "142", "mg/dL", "70 - 99"],
          ["HbA1c", "7,6", "%", "4,0 - 5,6"],
          ["Creatinină serică", "1,10", "mg/dL", "0,70 - 1,20"],
          ["eGFR (CKD-EPI)", "76", "mL/min/1,73m²", "> 60"],
          ["Potasiu seric", "4,6", "mmol/L", "3,5 - 5,1"],
          ["Sodiu seric", "139", "mmol/L", "136 - 145"],
          ["TSH", "2,1", "µUI/mL", "0,4 - 4,0"],
          ["TGP (ALT)", "32", "U/L", "< 41"],
        ],
      },
    ],
    issued: [
      { name: "Bilet de trimitere cardiologie — Dr. Adrian Popescu 30.09.2026.pdf", at: "2026-09-30T12:00", kind: "external_letter" },
    ],
  },

  // ---------------------------------------------------------------------------
  // c25 · SCRIBE (06-cardiologie-fa.md). 71-year-old retired, paroxysmal AF
  // found a year ago, on apixaban + bisoprolol; sinus rhythm and EF 60% at
  // the April control. Today: persistent AF, EF down to ~50%, TOE +
  // cardioversion planned. The missed doses and the St John's wort tea are
  // only in the conversation.
  {
    key: "c25",
    physician: "owner",
    firstName: "Viorica",
    familyName: "Popa",
    sex: "F",
    dob: "1955-03-22",
    cnas: "insured",
    idDoc: "CJ 274615",
    address: "Str. Mehedinți nr. 31, bl. M4, ap. 22",
    city: "Cluj-Napoca",
    county: "Cluj",
    postcode: "400672",
    familyDoctor: "Dr. Mihaela Rusu",
    internalCode: "CAP-02425",
    riskFactors: ["hta"],
    insurance: { house: "CJ", category: "pensionar", validFrom: "2026-01-01", validTo: "2026-12-31" },
    allergies: [
      {
        text: "Cotrimoxazol (Biseptol)",
        type: "medication",
        code: "alg.sulfonamide",
        reaction: "Erupție cutanată maculo-papuloasă pe trunchi",
        severity: "moderate",
        onset: "2016-03-01",
        source: "patient_declared",
        confirmed: true,
        notes: "Pete roșii pe corp după un tratament cu Biseptol, în 2016.",
      },
    ],
    history: [
      { category: "personal_pathological", description: "Fibrilație atrială paroxistică, diagnosticată în octombrie 2025; anticoagulare cu apixaban", icd10: "I48", onset: "2025-10-14", itemCode: "cond.fibrilatie_atriala", originVisit: 0 },
      { category: "personal_pathological", description: "Hipertensiune arterială esențială din 2012, tratată de medicul de familie", icd10: "I10", onset: "2012-01-01", itemCode: "cond.htn" },
      { category: "personal_pathological", description: "Boală de reflux gastro-esofagian, sub omeprazol", icd10: "K21.9", onset: "2019-01-01", itemCode: "cond.reflux" },
      { category: "risk_factor", description: "Nefumătoare; sedentară", icd10: null, onset: null, itemCode: "rf.sedentarism" },
    ],
    meds: [
      { name: "Eliquis 5 mg", dci: "Apixabanum", dose: "5 mg", freq: "1 comprimat la 12 ore, dimineața și seara", from: "2025-10-14" },
      { name: "Concor 2,5 mg", dci: "Bisoprololum", dose: "2,5 mg", freq: "1 comprimat dimineața", from: "2025-10-14" },
      { name: "Prestance 5 mg/5 mg", dci: "Perindoprilum + Amlodipinum", dose: "5 mg/5 mg", freq: "1 comprimat dimineața", from: "2021-06-01", external: true },
      { name: "Omeprazol 20 mg", dci: "Omeprazolum", dose: "20 mg", freq: "1 capsulă dimineața, pe nemâncate", from: "2019-01-01", external: true },
    ],
    supplements: [],
    visits: [
      {
        date: "2025-10-14T09:30",
        reason: "Palpitații neregulate, episodice — trimisă de medicul de familie",
        note: {
          motiv: "De aproximativ o lună, episoade de palpitații neregulate de 1-2 ore, care cedează spontan. Fără sincope, fără durere toracică. Un episod înregistrat de medicul de familie: fibrilație atrială.",
          istoric: "HTA esențială din 2012 sub Prestance 5 mg/5 mg. Fără cardiopatie ischemică. Reflux gastro-esofagian.",
          examen: "În ritm sinusal la consultație. Zgomote cardiace ritmice, fără sufluri. Fără edeme. EKG: ritm sinusal 72/min, fără preexcitație. Ecocardiografie: VS nedilatat, FE 60%, atriu stâng 41 mm, insuficiență mitrală minimă.",
          plan: "Fibrilație atrială paroxistică. CHA2DS2-VA 2 (vârstă, HTA): anticoagulare orală cu Eliquis 5 mg de două ori pe zi, fără întrerupere. Concor 2,5 mg dimineața pentru controlul frecvenței. Holter EKG 24 de ore. Se continuă Prestance și omeprazolul de la medicul de familie. Control la 6 luni.",
          ritm: "sinusal",
          alarma: false,
        },
        vitals: { sys: 136, dia: 82, hr: 72, weight: 69.5, height: 162, spo2: 97, temp: 36.5 },
        diagnoses: [
          { code: "I48", rank: "principal", certainty: "confirmed" },
          { code: "I10", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [
          { name: "Eliquis 5 mg", dci: "Apixabanum", dose: "5 mg", freq: "1 comprimat la 12 ore", days: 90 },
          { name: "Concor 2,5 mg", dci: "Bisoprololum", dose: "2,5 mg", freq: "1 comprimat dimineața", days: 90 },
        ],
        controlInDays: 180,
      },
      {
        date: "2026-04-07T10:00",
        reason: "Control la 6 luni — fibrilație atrială paroxistică",
        note: {
          motiv: "Un singur episod scurt de palpitații în ultimele luni. Ia Eliquis regulat. Urcă patru etaje fără dispnee.",
          istoric: "FA paroxistică din octombrie 2025, anticoagulată cu apixaban. HTA sub Prestance. Holter EKG din noiembrie: ritm sinusal, două episoade de FA sub 30 de minute.",
          examen: "Zgomote cardiace ritmice, fără sufluri. Fără edeme. EKG: ritm sinusal 68/min. Ecocardiografie: VS nedilatat, FE 60%, atriu stâng 42 mm.",
          plan: "Se continuă Eliquis 5 mg la 12 ore (fără criterii de reducere a dozei: vârsta sub 80 de ani, greutate peste 60 kg, creatinina sub 1,5) și Concor 2,5 mg dimineața. Aderența la anticoagulant este esențială. Analize înainte de control: creatinină, hemoleucogramă, ionogramă, TSH, NT-proBNP. Control la 6 luni.",
          ritm: "sinusal",
          alarma: false,
        },
        vitals: { sys: 132, dia: 80, hr: 68, weight: 70, height: 162, spo2: 97, temp: 36.6 },
        diagnoses: [
          { code: "I48", rank: "principal", certainty: "confirmed" },
          { code: "I10", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [
          { name: "Eliquis 5 mg", dci: "Apixabanum", dose: "5 mg", freq: "1 comprimat la 12 ore", days: 90 },
          { name: "Concor 2,5 mg", dci: "Bisoprololum", dose: "2,5 mg", freq: "1 comprimat dimineața", days: 90 },
        ],
        controlInDays: 180,
      },
    ],
    labs: [
      {
        collected: "2026-09-29",
        lab: "Synevo România",
        doc: "Buletin analize Synevo 29.09.2026.pdf",
        results: [
          ["Creatinină serică", "1,00", "mg/dL", "0,50 - 0,90"],
          ["eGFR (CKD-EPI)", "58", "mL/min/1,73m²", "> 60"],
          ["Potasiu seric", "4,2", "mmol/L", "3,5 - 5,1"],
          ["Hemoglobină", "12,8", "g/dL", "12,0 - 15,5"],
          ["TSH", "0,9", "µUI/mL", "0,4 - 4,0"],
          ["NT-proBNP", "1450", "pg/mL", "< 125"],
        ],
      },
    ],
    issued: [
      { name: "Ecocardiografie transtoracică 14.10.2025.pdf", at: "2025-10-14T09:55", visit: 0, kind: "imaging" },
      { name: "Scrisoare medicală — fibrilație atrială paroxistică 14.10.2025.pdf", at: "2025-10-14T10:05", visit: 0 },
      { name: "Ecocardiografie transtoracică 07.04.2026.pdf", at: "2026-04-07T10:20", visit: 1, kind: "imaging" },
    ],
  },

  // ---------------------------------------------------------------------------
  // c26 · SCRIBE (07-cardiologie-ic.md). 69-year-old retired, heart failure
  // with reduced EF after an anterior MI with stent in 2022, complete LBBB.
  // June control: EF 30%, creatinine 1.2, 78 kg. Today he is decompensated
  // and goes to hospital. The chart still lists furosemide and
  // spironolactone: that he stopped one and his family doctor the other is
  // only in the conversation.
  {
    key: "c26",
    physician: "owner",
    firstName: "Constantin",
    familyName: "Dumitru",
    sex: "M",
    dob: "1957-02-11",
    cnas: "insured",
    idDoc: "CJ 196437",
    address: "Str. Fântânele nr. 8, bl. F2, ap. 4",
    city: "Cluj-Napoca",
    county: "Cluj",
    postcode: "400294",
    familyDoctor: "Dr. Sorin Bălan",
    internalCode: "CAP-02426",
    riskFactors: ["fumat", "dislipidemie"],
    insurance: { house: "CJ", category: "pensionar", validFrom: "2026-01-01", validTo: "2026-12-31" },
    allergies: [],
    history: [
      { category: "personal_pathological", description: "Infarct miocardic anterior (martie 2022), stent farmacologic pe artera descendentă anterioară proximală", icd10: "I25.2", onset: "2022-03-08", itemCode: "cond.cardiopatie_ischemica" },
      { category: "personal_pathological", description: "Insuficiență cardiacă cu fracție de ejecție redusă (FE 30%), postinfarct", icd10: "I50.0", onset: "2022-03-08", itemCode: "cond.insuficienta_cardiaca" },
      { category: "personal_pathological", description: "Bloc de ram stâng complet, QRS 150 ms", icd10: null, onset: "2022-03-08" },
      { category: "personal_pathological", description: "Insuficiență mitrală funcțională moderată", icd10: null, onset: "2023-01-01" },
      { category: "surgical", description: "Angioplastie coronariană cu stent farmacologic pe DA proximală (martie 2022)", icd10: "Z95.5", onset: "2022-03-08" },
      { category: "risk_factor", description: "Fumător activ, a reluat fumatul după infarct", icd10: "Z72.0", onset: null, itemCode: "rf.fumat_activ" },
    ],
    meds: [
      { name: "Entresto 49 mg/51 mg", dci: "Sacubitrilum + Valsartanum", dose: "49 mg/51 mg", freq: "1 comprimat la 12 ore", from: "2023-02-14" },
      { name: "Concor 5 mg", dci: "Bisoprololum", dose: "5 mg", freq: "1 comprimat dimineața", from: "2022-06-01" },
      { name: "Forxiga 10 mg", dci: "Dapagliflozinum", dose: "10 mg", freq: "1 comprimat dimineața", from: "2023-02-14" },
      { name: "Verospiron 25 mg", dci: "Spironolactonum", dose: "25 mg", freq: "1 comprimat dimineața", from: "2022-06-01" },
      { name: "Furosemid 40 mg", dci: "Furosemidum", dose: "40 mg", freq: "1 comprimat dimineața", from: "2022-06-01" },
      { name: "Aspenter 75 mg", dci: "Acidum acetylsalicylicum", dose: "75 mg", freq: "1 comprimat la prânz, după masă", from: "2022-03-10" },
      { name: "Sortis 80 mg", dci: "Atorvastatinum", dose: "80 mg", freq: "1 comprimat seara", from: "2022-03-10" },
    ],
    supplements: [],
    visits: [
      {
        date: "2026-02-10T11:00",
        reason: "Control insuficiență cardiacă",
        note: {
          motiv: "Dispnee la eforturi moderate (două etaje), fără ortopnee. Greutate stabilă. Fumează în continuare câteva țigări pe zi.",
          istoric: "Infarct anterior în 2022 cu stent pe DA proximală. ICFEr postinfarct, BRS complet.",
          examen: "Zgomote cardiace ritmice, suflu sistolic II/VI la apex. Fără raluri de stază. Edeme gambiere absente. EKG: ritm sinusal 70/min, BRS complet, QRS 150 ms. Ecocardiografie: VS dilatat, hipokinezie anterioară și apicală, FE 32%, insuficiență mitrală funcțională moderată.",
          plan: "NYHA II, compensat. Se continuă Entresto 49 mg/51 mg la 12 ore, Concor 5 mg, Forxiga 10 mg, Verospiron 25 mg, Furosemid 40 mg dimineața, Aspenter 75 mg, Sortis 80 mg. Cântărire zilnică; lichide 1,5-2 litri pe zi, regim hiposodat. Oprirea fumatului — recomandată din nou. Creatinină și potasiu la medicul de familie. Control la 4 luni.",
          alarma: false,
        },
        vitals: { sys: 112, dia: 70, hr: 70, weight: 77.5, height: 170, spo2: 96, temp: 36.5 },
        diagnoses: [
          { code: "I50.0", rank: "principal", certainty: "confirmed" },
          { code: "I25.2", rank: "secondary", certainty: "confirmed" },
          { code: "Z95.5", rank: "secondary", certainty: "confirmed" },
          { code: "Z72.0", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [
          { name: "Entresto 49 mg/51 mg", dci: "Sacubitrilum + Valsartanum", dose: "49 mg/51 mg", freq: "1 comprimat la 12 ore", days: 90 },
          { name: "Forxiga 10 mg", dci: "Dapagliflozinum", dose: "10 mg", freq: "1 comprimat dimineața", days: 90 },
          { name: "Concor 5 mg", dci: "Bisoprololum", dose: "5 mg", freq: "1 comprimat dimineața", days: 90 },
          { name: "Verospiron 25 mg", dci: "Spironolactonum", dose: "25 mg", freq: "1 comprimat dimineața", days: 90 },
          { name: "Furosemid 40 mg", dci: "Furosemidum", dose: "40 mg", freq: "1 comprimat dimineața", days: 90 },
        ],
        controlInDays: 120,
      },
      {
        date: "2026-06-09T10:30",
        reason: "Control la 4 luni — insuficiență cardiacă",
        note: {
          motiv: "Dispnee la eforturi moderate, nemodificată. Fără ortopnee, fără edeme. Se cântărește zilnic: 78 kg.",
          istoric: "ICFEr postinfarct (2022), BRS complet, IM funcțională moderată. Sub tratament complet pentru insuficiență cardiacă.",
          examen: "Zgomote cardiace ritmice, suflu sistolic II/VI la apex. Murmur vezicular prezent bilateral, fără raluri. Fără edeme. EKG: ritm sinusal 72/min, BRS complet, QRS 150 ms, nemodificat. Ecocardiografie: FE 30%, IM funcțională moderată, VCI 16 mm, colabează inspirator.",
          plan: "NYHA II, euvolemic. Creatinină 1,2, potasiu 4,8 — se continuă tratamentul nemodificat, inclusiv Verospiron 25 mg și Furosemid 40 mg dimineața. Potasiu și creatinină la 2 luni, la medicul de familie. Regim hiposodat, lichide maximum 1,5-2 litri. Control la 4 luni sau mai devreme dacă ia 2 kg în 3 zile.",
          alarma: false,
        },
        vitals: { sys: 108, dia: 68, hr: 72, weight: 78, height: 170, spo2: 96, temp: 36.6 },
        diagnoses: [
          { code: "I50.0", rank: "principal", certainty: "confirmed" },
          { code: "I25.2", rank: "secondary", certainty: "confirmed" },
          { code: "Z72.0", rank: "secondary", certainty: "confirmed" },
        ],
        rx: [
          { name: "Entresto 49 mg/51 mg", dci: "Sacubitrilum + Valsartanum", dose: "49 mg/51 mg", freq: "1 comprimat la 12 ore", days: 120 },
          { name: "Forxiga 10 mg", dci: "Dapagliflozinum", dose: "10 mg", freq: "1 comprimat dimineața", days: 120 },
          { name: "Concor 5 mg", dci: "Bisoprololum", dose: "5 mg", freq: "1 comprimat dimineața", days: 120 },
          { name: "Verospiron 25 mg", dci: "Spironolactonum", dose: "25 mg", freq: "1 comprimat dimineața", days: 120 },
          { name: "Furosemid 40 mg", dci: "Furosemidum", dose: "40 mg", freq: "1 comprimat dimineața", days: 120 },
        ],
        controlInDays: 120,
      },
    ],
    labs: [
      {
        collected: "2026-06-04",
        lab: "Synevo România",
        results: [
          ["Creatinină serică", "1,20", "mg/dL", "0,70 - 1,20"],
          ["Potasiu seric", "4,8", "mmol/L", "3,5 - 5,1"],
          ["Sodiu seric", "137", "mmol/L", "136 - 145"],
          ["NT-proBNP", "1850", "pg/mL", "< 125"],
          ["Hemoglobină", "13,9", "g/dL", "13,0 - 17,0"],
        ],
      },
      {
        collected: "2026-10-02",
        lab: "Laborator cabinet medicină de familie",
        doc: "Buletin analize medicină de familie 02.10.2026.pdf",
        results: [
          ["NT-proBNP", "6800", "pg/mL", "< 125"],
          ["Creatinină serică", "1,60", "mg/dL", "0,70 - 1,20"],
          ["Potasiu seric", "4,9", "mmol/L", "3,5 - 5,1"],
          ["Sodiu seric", "132", "mmol/L", "136 - 145"],
        ],
      },
    ],
    issued: [
      { name: "Scrisoare medicală de externare — infarct miocardic anterior, angioplastie DA 15.03.2022.pdf", at: "2022-03-15T12:00", kind: "external_letter" },
      { name: "Ecocardiografie transtoracică 09.06.2026.pdf", at: "2026-06-09T10:50", visit: 1, kind: "imaging" },
    ],
  },

  // ---------------------------------------------------------------------------
  // c27 · SCRIBE (08-cardiologie-fa-noua.md). 71-year-old retired accountant,
  // sent by her family doctor for three weeks of irregular palpitations: new
  // AF of uncertain onset, apixaban started today. First cardiology visit, so
  // only the referral, her drugs and last week's labs. The conversation adds
  // the rest (self-started aspirin, near-daily NSAIDs, penicillin allergy,
  // family history, sleep apnoea, a fall on the stairs).
  {
    key: "c27",
    physician: "owner",
    firstName: "Magdalena",
    familyName: "Stoica",
    sex: "F",
    dob: "1955-06-11",
    cnas: "insured",
    idDoc: "CJ 318406",
    address: "Str. Observatorului nr. 52, bl. OS7, ap. 9",
    city: "Cluj-Napoca",
    county: "Cluj",
    postcode: "400363",
    familyDoctor: "Dr. Mihaela Georgescu",
    internalCode: "CAP-02427",
    riskFactors: ["hta", "diabet", "dislipidemie"],
    insurance: { house: "CJ", category: "pensionar", validFrom: "2026-01-01", validTo: "2026-12-31" },
    allergies: [],
    history: [
      { category: "personal_pathological", description: "Hipertensiune arterială esențială de aproximativ 15 ani, tratată de medicul de familie", icd10: "I10", onset: "2011-01-01", itemCode: "cond.htn" },
      { category: "personal_pathological", description: "Diabet zaharat tip 2 din 2018, sub metformin", icd10: "E11.9", onset: "2018-01-01", itemCode: "cond.dm2" },
      { category: "personal_pathological", description: "Dislipidemie, sub statină", icd10: "E78.5", onset: "2018-01-01", itemCode: "cond.dislipidemie" },
      { category: "personal_pathological", description: "Gonartroză bilaterală", icd10: "M17.9", onset: "2020-01-01", itemCode: "cond.artroza" },
      { category: "surgical", description: "Colecistectomie (2010)", icd10: null, onset: "2010-01-01" },
    ],
    meds: [
      { name: "Amlodipină 10 mg", dci: "Amlodipinum", dose: "10 mg", freq: "1 comprimat dimineața", from: "2016-01-01", external: true },
      { name: "Prestarium 5 mg", dci: "Perindoprilum", dose: "5 mg", freq: "1 comprimat dimineața", from: "2011-01-01", external: true },
      { name: "Metformin 1000 mg", dci: "Metforminum", dose: "1000 mg", freq: "1 comprimat la 12 ore, dimineața și seara", from: "2026-04-01", external: true },
      { name: "Rosuvastatină 10 mg", dci: "Rosuvastatinum", dose: "10 mg", freq: "1 comprimat seara", from: "2018-01-01", external: true },
    ],
    supplements: [],
    visits: [],
    labs: [
      {
        collected: "2026-09-29",
        lab: "Laborator cabinet medicină de familie",
        doc: "Buletin analize medicină de familie 29.09.2026.pdf",
        results: [
          ["Hemoglobină", "12,8", "g/dL", "12,0 - 15,5"],
          ["Trombocite", "230", "mii/µL", "150 - 400"],
          ["Creatinină serică", "1,10", "mg/dL", "0,50 - 1,10"],
          ["eGFR (CKD-EPI)", "51", "mL/min/1,73m²", "> 60"],
          ["Potasiu seric", "4,5", "mmol/L", "3,5 - 5,1"],
          ["Sodiu seric", "139", "mmol/L", "136 - 145"],
          ["TSH", "1,9", "µUI/mL", "0,4 - 4,0"],
          ["HbA1c", "7,4", "%", "4,0 - 5,6"],
          ["LDL colesterol", "96", "mg/dL", LIPIDS.ldl],
          ["TGP (ALT)", "24", "U/L", "< 33"],
          ["TGO (AST)", "22", "U/L", "< 32"],
        ],
      },
    ],
    issued: [
      { name: "Bilet de trimitere cardiologie — Dr. Mihaela Georgescu 29.09.2026.pdf", at: "2026-09-29T12:00", kind: "external_letter" },
      { name: "EKG medicină de familie 29.09.2026.pdf", at: "2026-09-29T11:30", kind: "external_letter" },
    ],
  },
];
