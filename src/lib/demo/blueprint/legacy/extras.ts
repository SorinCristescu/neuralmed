// COPY of scripts/patient-record-extras.ts (see ./profiles.ts for why).
//
// Second pass for seed-patient-record.ts: fills the columns the clinical story
// leaves empty, so every column of the cumulative record has data behind it.
//
// Two kinds of content:
//  1. CODES for rows the profile already wrote — terminology item codes
//     (tier1.terminology_item), CIM/ATC from tier1.medicines, the reaction
//     code, the visit a condition was diagnosed at. Applied with coalesce, so
//     a re-run never overwrites a value someone set by hand.
//  2. EXTRA ROWS for the columns a current, living patient's rows must leave
//     empty: ended_on (a STOPPED medication / supplement), resolved_date (a
//     RESOLVED condition), deactivation_* (a REFUTED allergy), valid_to (a
//     past insurance period). Filling those on the current rows would make the
//     record lie — Elena's anticoagulant "ended", an active allergy
//     "deactivated" — so each gets a row of its own, true to the story.
//
// Deliberately NOT filled, because any value would be false:
//  - patients.deceased_date, patients.legal_guardian (living adults);
//  - patient_supplement.supplement_id — tier1.supplements is empty, there is
//    no row to point at;
//  - cim_code for products absent from tier1.medicines (Verospiron, Ramipril
//    Sandoz, Biseptol) — a CIM of a different product would be wrong data;
//  - item_code where the catalogue has no entry (surgery, valvulopathy,
//    hyperuricaemia, physiological history).
//
// Strings in `match` are substrings of the profile's text — see
// patient-record-profiles.ts.

type Severity = "mild" | "moderate" | "severe" | "anaphylaxis";

export type Extras = {
  allergyCodes: {
    match: string;
    code: string;
    atc?: string;
    cim?: string;
    reaction: string;
  }[];
  historyCodes: { match: string; itemCode?: string; originVisit?: number }[];
  medCims: Record<string, string>;
  insurance: { exemption?: string; validTo: string };
  pastInsurance: {
    house: string;
    category: string;
    from: string;
    to: string;
    exemption?: string;
    verifiedAt: string;
  };
  /**
   * A row with the same name that is still active is CLOSED (status stopped,
   * ended_on) rather than duplicated — the medication list moved on.
   */
  stoppedMeds: {
    name: string;
    dci: string;
    cim?: string;
    dose: string;
    freq: string;
    from: string;
    to: string;
    external: boolean;
  }[];
  /** Taken now, missing from the profile's list; `external` = prescribed elsewhere. */
  activeMeds: { name: string; dci: string; cim: string; dose: string; freq: string; from: string; external: boolean }[];
  resolvedHistory: {
    category: "personal_pathological" | "surgical" | "risk_factor";
    itemCode?: string;
    icd10: string | null;
    description: string;
    onset: string;
    resolved: string;
    originVisit?: number;
  };
  refutedAllergy: {
    text: string;
    type: "medication" | "substance" | "food" | "environmental" | "other";
    /** Absent when the catalogue has no entry for this allergen. */
    code?: string;
    atc?: string;
    reaction: string;
    reactionCode: string;
    severity: Severity;
    onset: string | null;
    notes: string;
    reason: string;
    at: string;
  };
  /** Extra active supplement for profiles that had none. */
  supplement?: { text: string; dose: string; from: string; recordedAt: string };
  stoppedSupplement: { text: string; dose: string; from: string; to: string; recordedAt: string };
  /** Patient-declared, NOT confirmed — lands in the "De la pacient" block. */
  declaration: { category: "personal_pathological" | "risk_factor"; itemCode?: string; icd10: string | null; description: string; at: string };
};

const CIM = {
  tritace10: "W62447001",
  sortis20: "W71465001",
  sortis40: "W71466001",
  aspenter75: "W08199001",
  eliquis5: "W65620009",
  concor5: "W66285001",
  concor25: "W66288001",
  prestarium5: "W42664001",
  betalocZok25: "W66034001",
  sorbifer: "W10038001",
  plavix75: "W69341001",
  crestor20: "W70128001",
  crestor40: "W70131001",
  siofor1000: "W42349001",
  nitromintSpray: "W07257001",
  micardis80: "W05785001",
  norvasc10: "W71501001",
  tertensif: "W03592001",
  entresto97: "W64481001",
  entresto49: "W64480001",
  jardiance10: "W60940001",
  furosemid40: "W03264001",
  ospen: "W41594001",
  nurofen: "W65692001",
  codeina: "W01407003",
  enap10: "W02922001",
  duphaston10: "W70392001",
} as const;

export const EXTRAS: Record<string, Extras> = {
  "Alexandru Ciobanu": {
    allergyCodes: [
      { match: "Penicilină", code: "alg.peniciline", atc: "J01C", cim: CIM.ospen, reaction: "reac.eruptie" },
      { match: "Polen", code: "alg.polen", reaction: "reac.respirator" },
    ],
    historyCodes: [
      { match: "infarct miocardic acut la 58", itemCode: "fam.infarct_precoce" },
      { match: "Hipertensiune arterială esențială, diagnosticată", itemCode: "cond.htn", originVisit: 0 },
      { match: "Hiperlipidemie mixtă", itemCode: "cond.dislipidemie", originVisit: 1 },
      { match: "Tabagism", itemCode: "rf.fumat_fost" },
      { match: "Vaccinare antigripală", itemCode: "vac.gripal", originVisit: 1 },
    ],
    medCims: { "Tritace 10 mg": CIM.tritace10, "Sortis 20 mg": CIM.sortis20, "Aspenter 75 mg": CIM.aspenter75 },
    insurance: { validTo: "2026-12-31" },
    pastInsurance: { house: "CASMB", category: "salariat", from: "2024-01-01", to: "2024-12-31", verifiedAt: "2024-03-11T10:00:00+02:00" },
    stoppedMeds: [
      { name: "Ramipril Sandoz 5 mg", dci: "Ramiprilum", dose: "5 mg", freq: "1 dată pe zi, dimineața", from: "2025-06-12", to: "2025-10-09", external: false },
    ],
    activeMeds: [],
    resolvedHistory: {
      category: "personal_pathological",
      icd10: "B15.9",
      description: "Hepatită acută virală A (1998), vindecată fără sechele",
      onset: "1998-09-01",
      resolved: "1998-12-01",
    },
    refutedAllergy: {
      text: "Aspirină",
      type: "medication",
      code: "alg.salicilati",
      atc: "N02BA",
      reaction: "Arsuri epigastrice",
      reactionCode: "reac.digestiv",
      severity: "mild",
      onset: null,
      notes: "Declarată de pacient la chestionarul pre-consultație.",
      reason: "Intoleranță digestivă, nu alergie — tolerează Aspenter 75 mg din februarie 2026 fără reacții.",
      at: "2026-07-08T09:20:00+03:00",
    },
    stoppedSupplement: { text: "Ginseng extract 500 mg", dose: "1 capsulă pe zi", from: "2025-03-01", to: "2025-06-12", recordedAt: "2025-06-12T09:40:00+03:00" },
    declaration: { category: "personal_pathological", icd10: "K21.9", description: "Arsuri retrosternale după mese copioase, ocazional", at: "2026-07-07T20:15:00+03:00" },
  },

  "Elena Rusu": {
    allergyCodes: [{ match: "Sulfonamide", code: "alg.sulfonamide", atc: "J01E", reaction: "reac.urticarie" }],
    historyCodes: [
      { match: "accident vascular cerebral ischemic la 72", itemCode: "fam.avc" },
      { match: "Hipertensiune arterială esențială din 2012", itemCode: "cond.htn" },
      { match: "Fibrilație atrială paroxistică", itemCode: "cond.fibrilatie_atriala", originVisit: 1 },
      { match: "Vaccinare antigripală", itemCode: "vac.gripal" },
    ],
    medCims: { "Eliquis 5 mg": CIM.eliquis5, "Concor 5 mg": CIM.concor5, "Prestarium 5 mg": CIM.prestarium5 },
    insurance: {
      exemption: "Pensionar cu venituri din pensie sub plafonul legal — scutit de plata CASS (Legea 95/2006, art. 154)",
      validTo: "2026-12-31",
    },
    pastInsurance: { house: "CASMB", category: "salariat", from: "2023-01-01", to: "2024-12-31", verifiedAt: "2024-02-20T09:00:00+02:00" },
    stoppedMeds: [
      { name: "Tertensif SR 1,5 mg", dci: "Indapamidum", cim: CIM.tertensif, dose: "1,5 mg", freq: "1 dată pe zi, dimineața", from: "2012-05-01", to: "2024-03-01", external: true },
    ],
    activeMeds: [],
    resolvedHistory: {
      category: "personal_pathological",
      itemCode: "cond.litiaza_biliara",
      icd10: "K80.2",
      description: "Litiază veziculară simptomatică — rezolvată prin colecistectomie (2018)",
      onset: "2017-11-01",
      resolved: "2018-09-01",
    },
    refutedAllergy: {
      text: "Iod / substanță de contrast iodată",
      type: "substance",
      code: "alg.contrast_iodat",
      atc: "V08A",
      reaction: "Senzație de căldură la injectare",
      reactionCode: "reac.altele",
      severity: "mild",
      onset: "2018-08-01",
      notes: "Declarată de pacientă — reacție la CT abdominal cu contrast, 2018.",
      reason: "Senzație de căldură fiziologică la injectarea contrastului, nu reacție alergică; a efectuat angio-CT în 2024 fără incidente.",
      at: "2025-11-27T09:45:00+02:00",
    },
    stoppedSupplement: { text: "Ginkgo biloba 120 mg", dose: "1 comprimat pe zi", from: "2024-09-01", to: "2025-11-27", recordedAt: "2025-11-06T10:05:00+02:00" },
    declaration: { category: "personal_pathological", icd10: "G47.0", description: "Insomnie de adormire, de aproximativ 6 luni", at: "2026-09-09T21:30:00+03:00" },
  },

  "Ioana Neagu": {
    allergyCodes: [
      { match: "Ibuprofen", code: "alg.ains", atc: "M01AE01", cim: CIM.nurofen, reaction: "reac.angioedem" },
      { match: "Arahide", code: "alg.arahide", reaction: "reac.urticarie" },
    ],
    historyCodes: [
      { match: "Mama — prolaps", itemCode: "fam.cardiovascular" },
      { match: "Prolaps de valvă mitrală cu regurgitare", originVisit: 1 },
      { match: "Anemie feriprivă", itemCode: "cond.anemie", originVisit: 0 },
      { match: "Consum crescut de cafea", itemCode: "rf.alimentatie" },
    ],
    medCims: { "Betaloc ZOK 25 mg": CIM.betalocZok25, "Sorbifer Durules": CIM.sorbifer },
    insurance: { validTo: "2026-12-31" },
    pastInsurance: { house: "CASMB", category: "salariat", from: "2024-01-01", to: "2024-12-31", verifiedAt: "2024-05-06T11:00:00+03:00" },
    stoppedMeds: [
      { name: "Nurofen Express Forte 400 mg", dci: "Ibuprofenum", cim: CIM.nurofen, dose: "400 mg", freq: "la nevoie, maxim 3 pe zi", from: "2019-05-20", to: "2019-06-01", external: true },
    ],
    activeMeds: [
      { name: "Duphaston 10 mg", dci: "Dydrogesteronum", cim: CIM.duphaston10, dose: "10 mg", freq: "de 2 ori pe zi, zilele 16-25 ale ciclului", from: "2026-04-20", external: true },
    ],
    resolvedHistory: {
      category: "personal_pathological",
      icd10: "R00.0",
      description: "Tahicardie sinusală simptomatică — remisă sub beta-blocant și corectarea anemiei",
      onset: "2026-01-01",
      resolved: "2026-07-21",
      originVisit: 0,
    },
    refutedAllergy: {
      text: "Penicilină",
      type: "medication",
      code: "alg.peniciline",
      atc: "J01C",
      reaction: "Erupție cutanată în copilărie",
      reactionCode: "reac.eruptie",
      severity: "mild",
      onset: "1986-01-01",
      notes: "Declarată de pacientă, din relatarea mamei.",
      reason: "A urmat tratament cu amoxicilină în 2024 (prescris de medicul de familie) fără nicio reacție — alergie infirmată.",
      at: "2026-04-14T10:30:00+03:00",
    },
    stoppedSupplement: { text: "Ceai de slăbit cu senna", dose: "1 cană seara", from: "2025-10-01", to: "2026-03-30", recordedAt: "2026-03-30T11:40:00+03:00" },
    declaration: { category: "personal_pathological", itemCode: "cond.migrena", icd10: "G43.9", description: "Migrene menstruale, 1-2 episoade pe lună", at: "2026-07-20T19:00:00+03:00" },
  },

  "Mihai Enache": {
    allergyCodes: [{ match: "contrast iodată", code: "alg.contrast_iodat", atc: "V08A", reaction: "reac.urticarie" }],
    historyCodes: [
      { match: "Tatăl — infarct miocardic la 61", itemCode: "fam.infarct_precoce" },
      { match: "Diabet zaharat tip 2 din 2019", itemCode: "cond.dm2" },
      { match: "Boală cardiacă ischemică", itemCode: "cond.cardiopatie_ischemica", originVisit: 0 },
      { match: "Hipercolesterolemie pură", itemCode: "cond.dislipidemie" },
      { match: "Angioplastie coronariană cu implant", originVisit: 1 },
      { match: "Fost fumător", itemCode: "rf.fumat_fost" },
    ],
    medCims: {
      "Aspenter 75 mg": CIM.aspenter75,
      "Plavix 75 mg": CIM.plavix75,
      "Crestor 20 mg": CIM.crestor20,
      "Concor 5 mg": CIM.concor5,
      "Siofor 1000 mg": CIM.siofor1000,
      "Nitromint spray": CIM.nitromintSpray,
    },
    insurance: { validTo: "2026-12-31" },
    pastInsurance: { house: "CASIF", category: "salariat", from: "2024-01-01", to: "2024-12-31", verifiedAt: "2024-04-02T09:30:00+03:00" },
    // Crestor went 20 → 40 mg on 14.05.2026 (visit 3), but the profile's
    // medication list still carries the 20 mg row as active: the stop closes
    // it, and 40 mg is added below. Jardiance is the diabetologist's.
    stoppedMeds: [
      { name: "Crestor 20 mg", dci: "Rosuvastatinum", cim: CIM.crestor20, dose: "20 mg", freq: "1 dată pe zi, seara", from: "2025-12-03", to: "2026-05-14", external: false },
    ],
    activeMeds: [
      { name: "Crestor 40 mg", dci: "Rosuvastatinum", cim: CIM.crestor40, dose: "40 mg", freq: "1 dată pe zi, seara", from: "2026-05-14", external: false },
      { name: "Jardiance 10 mg", dci: "Empagliflozinum", cim: CIM.jardiance10, dose: "10 mg", freq: "1 dată pe zi, dimineața", from: "2026-05-08", external: true },
    ],
    resolvedHistory: {
      category: "personal_pathological",
      icd10: "I20.8",
      description: "Angină pectorală de efort — fără recurență după angioplastia din ianuarie 2026",
      onset: "2025-10-20",
      resolved: "2026-01-14",
      originVisit: 0,
    },
    refutedAllergy: {
      text: "Metformin",
      type: "medication",
      atc: "A10BA02",
      reaction: "Diaree la începutul tratamentului",
      reactionCode: "reac.digestiv",
      severity: "mild",
      onset: "2019-04-01",
      notes: "Declarată de pacient ca alergie.",
      reason: "Efect advers digestiv tranzitoriu, cunoscut, nu alergie — tolerează Siofor 1000 mg de 2 ori pe zi din 2019.",
      at: "2025-12-03T09:40:00+02:00",
    },
    supplement: { text: "Vitamina D3 1000 UI", dose: "1 comprimat pe zi", from: "2026-02-01", recordedAt: "2026-05-14T09:20:00+03:00" },
    stoppedSupplement: { text: "Ginkgo biloba 120 mg", dose: "1 comprimat pe zi", from: "2025-01-01", to: "2026-01-14", recordedAt: "2025-12-03T09:10:00+02:00" },
    declaration: { category: "risk_factor", itemCode: "rf.stres", icd10: null, description: "Stres profesional crescut, program prelungit", at: "2026-08-26T18:30:00+03:00" },
  },

  "Cristian Barbu": {
    allergyCodes: [{ match: "acarieni", code: "alg.acarieni", reaction: "reac.respirator" }],
    historyCodes: [
      { match: "Ambii părinți hipertensivi", itemCode: "fam.htn" },
      { match: "Boală cardiacă hipertensivă cu hipertrofie", itemCode: "cond.htn", originVisit: 0 },
      { match: "apnee obstructivă în somn sever", itemCode: "cond.apnee_somn", originVisit: 1 },
      { match: "Obezitate grad II", itemCode: "cond.obezitate" },
      { match: "Hiperuricemie asimptomatică", originVisit: 0 },
      { match: "Consum de alcool", itemCode: "rf.alcool" },
    ],
    medCims: { "Micardis 80 mg": CIM.micardis80, "Norvasc 10 mg": CIM.norvasc10, "Tertensif SR 1,5 mg": CIM.tertensif },
    insurance: { validTo: "2026-12-31" },
    pastInsurance: { house: "CASMB", category: "salariat", from: "2024-01-01", to: "2024-12-31", verifiedAt: "2024-01-15T08:30:00+02:00" },
    stoppedMeds: [
      { name: "Enap 10 mg", dci: "Enalaprilum", cim: CIM.enap10, dose: "10 mg", freq: "1 dată pe zi", from: "2024-06-01", to: "2026-01-20", external: true },
    ],
    activeMeds: [],
    resolvedHistory: {
      category: "personal_pathological",
      itemCode: "cond.lombalgie",
      icd10: "M54.5",
      description: "Lombalgie acută după efort fizic (2024), remisă sub fizioterapie",
      onset: "2024-03-01",
      resolved: "2024-05-15",
    },
    refutedAllergy: {
      text: "Ou",
      type: "food",
      code: "alg.ou",
      reaction: "Disconfort abdominal",
      reactionCode: "reac.digestiv",
      severity: "mild",
      onset: null,
      notes: "Declarat de pacient la chestionarul pre-consultație.",
      reason: "Consumă ou zilnic fără simptome; disconfortul relatat nu are caracter alergic — infirmat la anamneză.",
      at: "2026-01-20T09:05:00+02:00",
    },
    supplement: { text: "Magneziu 300 mg", dose: "1 comprimat seara", from: "2026-06-01", recordedAt: "2026-06-23T08:40:00+03:00" },
    stoppedSupplement: { text: "Supliment de slăbit cu sinefrină", dose: "2 capsule pe zi", from: "2025-11-01", to: "2026-01-20", recordedAt: "2026-01-20T08:45:00+02:00" },
    declaration: { category: "risk_factor", itemCode: "rf.somn", icd10: null, description: "Lucrează în ture de noapte de 2 ori pe săptămână", at: "2026-09-28T22:00:00+03:00" },
  },

  "Ana Constantin": {
    allergyCodes: [
      { match: "Codeină", code: "alg.opioide", atc: "R05DA04", cim: CIM.codeina, reaction: "reac.digestiv" },
      { match: "Latex", code: "alg.latex", reaction: "reac.eruptie" },
    ],
    historyCodes: [
      { match: "Mama — insuficiență cardiacă", itemCode: "fam.cardiovascular" },
      { match: "Infarct miocardic acut anterior", itemCode: "cond.cardiopatie_ischemica" },
      { match: "Insuficiență cardiacă cu fracție de ejecție redusă", itemCode: "cond.insuficienta_cardiaca", originVisit: 0 },
      { match: "Hipertensiune arterială esențială din 2010", itemCode: "cond.htn" },
      { match: "Vaccinare antigripală", itemCode: "vac.gripal" },
    ],
    medCims: {
      "Entresto 97/103 mg": CIM.entresto97,
      "Concor 5 mg": CIM.concor5,
      "Jardiance 10 mg": CIM.jardiance10,
      "Furosemid 40 mg": CIM.furosemid40,
      "Aspenter 75 mg": CIM.aspenter75,
      "Sortis 40 mg": CIM.sortis40,
    },
    insurance: {
      exemption: "Pensionar de invaliditate — scutit de plata contribuției (Legea 95/2006, art. 154)",
      validTo: "2026-12-31",
    },
    pastInsurance: { house: "CASMB", category: "salariat", from: "2020-01-01", to: "2024-12-31", verifiedAt: "2023-05-02T10:00:00+03:00" },
    stoppedMeds: [
      { name: "Entresto 49/51 mg", dci: "Sacubitrilum + valsartanum", cim: CIM.entresto49, dose: "49/51 mg", freq: "de 2 ori pe zi", from: "2026-03-05", to: "2026-05-19", external: false },
      { name: "Concor Cor 2,5 mg", dci: "Bisoprololum", cim: CIM.concor25, dose: "2,5 mg", freq: "1 dată pe zi, dimineața", from: "2026-03-05", to: "2026-05-19", external: false },
    ],
    activeMeds: [],
    resolvedHistory: {
      category: "personal_pathological",
      icd10: "J18.9",
      description: "Pneumonie comunitară (februarie 2022), vindecată",
      onset: "2022-02-01",
      resolved: "2022-03-01",
    },
    refutedAllergy: {
      text: "Aspirină",
      type: "medication",
      code: "alg.salicilati",
      atc: "N02BA",
      reaction: "Epistaxis",
      reactionCode: "reac.altele",
      severity: "mild",
      onset: "2023-06-01",
      notes: "Declarată de pacientă după un episod de sângerare nazală.",
      reason: "Epistaxisul este un efect antiagregant cunoscut, nu o reacție alergică — tratamentul cu Aspenter 75 mg se continuă.",
      at: "2026-01-22T10:10:00+02:00",
    },
    stoppedSupplement: { text: "Sunătoare (Hypericum perforatum)", dose: "1 capsulă pe zi", from: "2025-06-01", to: "2026-01-22", recordedAt: "2026-01-22T09:50:00+02:00" },
    declaration: { category: "personal_pathological", itemCode: "cond.artroza", icd10: null, description: "Dureri de genunchi la mers prelungit", at: "2026-09-01T17:45:00+03:00" },
  },
};
