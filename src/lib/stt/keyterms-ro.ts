// Romanian cardiology keyterms sent to ElevenLabs Scribe as the `keyterms`
// parameter, which biases recognition toward domain vocabulary. This module is
// the single source of truth: the live scribe pipeline (@/lib/stt/dispatch) and
// the accuracy benchmark (scripts/stt-benchmark.ts) both read it.
//
// Batch Scribe v2 accepts up to 1000 keyterms of 50 characters each, and adds
// $0.05/h on top of the $0.22/h base rate. Keep entries diacriticized — Scribe
// returns Romanian with diacritics and the biasing is matched on the surface
// form. Realtime Scribe has a far tighter budget (50 terms x 20 chars), so do
// NOT reuse this list on the reception stream without trimming it.

export const CARDIOLOGY_KEYTERMS_RO: string[] = [
  // Diagnoses & conditions
  "hipertensiune arterială",
  "hipertensiune esențială",
  "hipotensiune",
  "fibrilație atrială",
  "flutter atrial",
  "tahicardie supraventriculară",
  "tahicardie ventriculară",
  "bradicardie sinusală",
  "aritmie extrasistolică",
  "extrasistole ventriculare",
  "extrasistole atriale",
  "bloc atrioventricular",
  "bloc de ramură stângă",
  "bloc de ramură dreaptă",
  "insuficiență cardiacă",
  "insuficiență cardiacă congestivă",
  "insuficiență ventriculară stângă",
  "cardiomiopatie dilatativă",
  "cardiomiopatie hipertrofică",
  "cardiopatie ischemică",
  "angină pectorală",
  "angină instabilă",
  "infarct miocardic",
  "infarct miocardic acut",
  "sindrom coronarian acut",
  "ateroscleroză",
  "stenoză aortică",
  "insuficiență mitrală",
  "insuficiență aortică",
  "insuficiență tricuspidiană",
  "prolaps de valvă mitrală",
  "regurgitare mitrală",
  "pericardită",
  "miocardită",
  "endocardită",
  "embolie pulmonară",
  "tromboză venoasă profundă",
  "tromboflebită",
  "anevrism de aortă",
  "disecție de aortă",
  "arteriopatie obliterantă",
  "boală vasculară periferică",
  "varice hidrostatice",
  "cord pulmonar cronic",
  "hipertensiune pulmonară",
  "edem pulmonar acut",
  "șoc cardiogen",
  "stop cardiorespirator",
  "sincopă vasovagală",
  "lipotimie",
  "dislipidemie",
  "hipercolesterolemie",
  "hipertrigliceridemie",
  "diabet zaharat",
  "sindrom metabolic",
  "obezitate abdominală",
  "boală renală cronică",
  "accident vascular cerebral",
  "atac ischemic tranzitoriu",

  // Symptoms & signs
  "dispnee de efort",
  "dispnee paroxistică nocturnă",
  "ortopnee",
  "palpitații",
  "durere retrosternală",
  "durere precordială",
  "junghi toracic",
  "edeme gambiere",
  "edeme perimaleolare",
  "cianoză periferică",
  "vertij",
  "cefalee occipitală",
  "astenie fizică",
  "fatigabilitate",
  "claudicație intermitentă",
  "sufluri cardiace",
  "suflu sistolic",
  "suflu diastolic",
  "galop ventricular",
  "raluri de stază",
  "turgescență jugulară",
  "hepatomegalie de stază",
  "reflux hepatojugular",
  "puls filiform",
  "puls aritmic",
  "zgomote cardiace ritmice",

  // Measurements & findings
  "tensiune arterială",
  "tensiune sistolică",
  "tensiune diastolică",
  "milimetri coloană de mercur",
  "frecvență cardiacă",
  "alură ventriculară",
  "bătăi pe minut",
  "fracție de ejecție",
  "ritm sinusal",
  "interval PR",
  "segment ST",
  "supradenivelare de segment ST",
  "subdenivelare de segment ST",
  "undă T negativă",
  "undă Q patologică",
  "interval QT prelungit",
  "hipertrofie ventriculară stângă",
  "dilatare atrială stângă",
  "colesterol total",
  "LDL colesterol",
  "HDL colesterol",
  "trigliceride",
  "glicemie à jeun",
  "hemoglobină glicozilată",
  "creatinină serică",
  "rată de filtrare glomerulară",
  "potasemie",
  "natremie",
  "NT-proBNP",
  "troponină",
  "INR",
  "timp de protrombină",
  "D-dimeri",
  "saturație de oxigen",

  // Investigations & procedures
  "electrocardiogramă",
  "ecocardiografie transtoracică",
  "ecocardiografie transesofagiană",
  "monitorizare Holter",
  "Holter tensional",
  "test de efort",
  "ergometrie",
  "coronarografie",
  "angioplastie coronariană",
  "stent farmacologic",
  "bypass aortocoronarian",
  "cardioversie electrică",
  "ablație prin cateter",
  "cardiostimulator",
  "pacemaker",
  "defibrilator implantabil",
  "scintigrafie miocardică",
  "angio-CT coronarian",
  "rezonanță magnetică cardiacă",
  "ecografie Doppler",
  "indice gleznă-braț",
  "puncție pericardică",
  "revascularizare miocardică",

  // Medication (substances & classes)
  "metoprolol",
  "bisoprolol",
  "carvedilol",
  "nebivolol",
  "atenolol",
  "perindopril",
  "ramipril",
  "enalapril",
  "lisinopril",
  "candesartan",
  "valsartan",
  "telmisartan",
  "losartan",
  "amlodipină",
  "lercanidipină",
  "diltiazem",
  "verapamil",
  "indapamidă",
  "hidroclorotiazidă",
  "furosemid",
  "torasemid",
  "spironolactonă",
  "eplerenonă",
  "atorvastatină",
  "rosuvastatină",
  "simvastatină",
  "ezetimib",
  "fenofibrat",
  "aspenter",
  "acid acetilsalicilic",
  "clopidogrel",
  "ticagrelor",
  "prasugrel",
  "apixaban",
  "rivaroxaban",
  "dabigatran",
  "edoxaban",
  "acenocumarol",
  "warfarină",
  "sintrom",
  "digoxin",
  "amiodaronă",
  "propafenonă",
  "sotalol",
  "ivabradină",
  "sacubitril valsartan",
  "dapagliflozin",
  "empagliflozin",
  "metformin",
  "nitroglicerină",
  "izosorbid mononitrat",
  "molsidomină",
  "trimetazidină",
  "pentoxifilin",
  "sulodexid",
  "heparină fracționată",
  "enoxaparină",

  // Dosing & administration
  "miligrame",
  "micrograme",
  "comprimat filmat",
  "o dată pe zi",
  "de două ori pe zi",
  "dimineața și seara",
  "înainte de masă",
  "după masă",
  "subcutanat",
  "intravenos",
  "per os",
  "doză de încărcare",
  "doză de întreținere",
  "schemă terapeutică",
  "contraindicație",
  "interacțiune medicamentoasă",
  "reacție adversă",
];

/**
 * Specialty-NEUTRAL vocabulary: vital signs, common lab analytes, dosing and
 * administration. Every specialty measures blood pressure and writes "de două
 * ori pe zi", so unlike the cardiology terms below this carries no biasing
 * risk when sent to the wrong clinic.
 *
 * These strings also appear in CARDIOLOGY_KEYTERMS_RO; keytermsForSpecialty()
 * dedupes, so the duplication is intentional — the curated cardiology list
 * stays readable as one artifact rather than being split for assembly.
 */
export const CORE_KEYTERMS_RO: string[] = [
  // Vital signs
  "tensiune arterială",
  "tensiune sistolică",
  "tensiune diastolică",
  "milimetri coloană de mercur",
  "frecvență cardiacă",
  "bătăi pe minut",
  "saturație de oxigen",

  // Analytes ordered across specialties
  "glicemie à jeun",
  "hemoglobină glicozilată",
  "creatinină serică",
  "rată de filtrare glomerulară",
  "potasemie",
  "natremie",
  "colesterol total",
  "LDL colesterol",
  "HDL colesterol",
  "trigliceride",
  "INR",
  "timp de protrombină",
  "D-dimeri",

  // Dosing & administration
  "miligrame",
  "micrograme",
  "comprimat filmat",
  "o dată pe zi",
  "de două ori pe zi",
  "dimineața și seara",
  "înainte de masă",
  "după masă",
  "subcutanat",
  "intravenos",
  "per os",
  "doză de încărcare",
  "doză de întreținere",
  "schemă terapeutică",
  "contraindicație",
  "interacțiune medicamentoasă",
  "reacție adversă",
];

/**
 * Curated per-specialty vocabulary. Keys are `tier1.practices.specialty`.
 *
 * WHY THIS IS NOT DERIVED FROM THE NOMENCLATORS. Keyterms bias on the exact
 * surface form, and neither nomenclator carries the spoken form:
 *   - tier1.icd10_codes stores labels WITHOUT diacritics ("Insuficienta
 *     nereumatismala (valva) tricuspida"), so seeding from it would bias
 *     Scribe toward stripping diacritics out of clinical records.
 *   - tier1.medicines.dci is Latin nominative ("ATORVASTATINUM"), not what a
 *     physician says ("atorvastatină"). Zero of six curated drug names match.
 * Both are correct as nomenclatures and wrong as transcription vocabulary.
 * A list here is hand-curated spoken Romanian or it does not exist.
 */
const BY_SPECIALTY: Record<string, string[]> = {
  // Written for the cardiology pilot practice (TASK-029).
  cardiologie: CARDIOLOGY_KEYTERMS_RO,
  // Heavy vocabulary overlap with the adult list; the pediatric-specific
  // terms it lacks (canal arterial, coarctație…) are a gap, not a hazard.
  cardiologie_pediatrica: CARDIOLOGY_KEYTERMS_RO,
};

/**
 * Specialties whose keyterms have cleared the accuracy gate in
 * scripts/stt-benchmark.ts (WER ≤15%, medical-term recall ≥90%) on real audio
 * for that specialty. NOTHING is sent to Scribe unless it is listed here.
 *
 * A wrong keyterm makes a transcript worse and that transcript becomes a
 * clinical record, so "curated but unmeasured" is not good enough to ship.
 * Adding a key here is the deliberate act that turns a list on, and it should
 * happen in the same change that records the numbers in
 * docs/decisions/stt-benchmark.md.
 *
 * `cardiologie` is GRANDFATHERED: it was hand-curated against the actual
 * pilot practice and shipped before this gate existed. Its benchmark is still
 * open (docs/decisions/elevenlabs-model-and-plan.md §7) — if you would rather
 * fail closed, delete the two entries below and cardiology sends nothing until
 * the numbers exist.
 */
const BENCHMARK_CLEARED = new Set<string>([
  "cardiologie",
  "cardiologie_pediatrica",
]);

/**
 * Keyterms for a practice's specialty: the neutral core plus that specialty's
 * curated list, deduped. Returns `undefined` when the specialty has no
 * benchmark-cleared list, and `requestChunkTranscription` then omits the
 * parameter — plain scribe_v2, already ≤5% WER on Romanian.
 *
 * The core list rides along with a cleared specialty rather than shipping on
 * its own: it has not been benchmarked in isolation either, and the gate
 * applies to everything that reaches Scribe.
 */
export function keytermsForSpecialty(
  code: string | null | undefined,
): string[] | undefined {
  if (!code || !BENCHMARK_CLEARED.has(code)) return undefined;
  const list = BY_SPECIALTY[code];
  if (!list) return undefined;
  return [...new Set([...CORE_KEYTERMS_RO, ...list])];
}
