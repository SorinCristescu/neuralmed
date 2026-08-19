// Platform controlled-terminology seed (W1, migration 0059).
// Spec: docs/patient-record-implementation-en.md §4.
//
// ⚠️ CLINICAL REVIEW PENDING. These entries are authored to be clinically
// conventional and are seeded with `source = 'platform_seed_v1'` so the review
// queue is a WHERE clause. A physician must sign off before the patient portal
// exposes them — particularly the allergen list, where a label a patient does
// not recognise means a declaration that never gets made.
//
// TWO LABELS PER ENTRY (§4.2) is the whole point: the patient sees
// `labelPatient` in plain Romanian, the physician sees `labelClinical`, and the
// STORED VALUE IS THE CODE. One entity, two renderings.
//
// ⚠️ `code` is IDENTITY — internal, stable, never reused. `icd10Code` /
// `atcCode` are BINDINGS. Clinical rows reference `code`, never the external
// string, so adopting a licensed vocabulary later (SNOMED CT) stays an
// additive column plus a mapping pass rather than a rewrite (audit R8).
//
// SCOPE (product decision, 2026-07-30): allergens are CLASS-LEVEL only. Spec
// §4.3 — "Recording at class level is legitimate and must not be forced down
// to a substance the patient cannot know." Patients declare "penicilină", not
// "AMOXICILLINUM". Substance-level entries are deferred; the free-text hatch
// (§4.4) absorbs the tail and its occurrence counter drives what gets promoted.

export type SeedItem = {
  /** Stable internal identity. Never reused, never derived from a binding. */
  code: string;
  labelPatient: string;
  labelClinical: string;
  synonyms?: string[];
  /** Binding, not identity. */
  icd10Code?: string;
  /** Binding, not identity. ATC class for drug allergens. */
  atcCode?: string;
  category?: string;
  /** Default true; false hides the entry from patient-facing pickers. */
  patientSelectable?: boolean;
};

// ---------------------------------------------------------------------------
// allergen — class level, ATC-bound where the class is a drug group
// ---------------------------------------------------------------------------
const allergen: SeedItem[] = [
  // Medicamente. atcCode is the ATC level-3/4 group the class corresponds to,
  // which is what lets a future interaction check resolve a prescribed CIM
  // code up to a declared class.
  { code: "alg.peniciline", labelPatient: "Penicilină și antibiotice înrudite", labelClinical: "Alergie la peniciline", atcCode: "J01C", category: "medicament", synonyms: ["penicilina", "amoxicilina", "augmentin", "ampicilina", "moldamin"] },
  { code: "alg.cefalosporine", labelPatient: "Cefalosporine", labelClinical: "Alergie la cefalosporine", atcCode: "J01D", category: "medicament", synonyms: ["cefalexina", "ceftriaxona", "cefuroxima", "zinnat"] },
  { code: "alg.sulfonamide", labelPatient: "Sulfamide (biseptol)", labelClinical: "Alergie la sulfonamide", atcCode: "J01E", category: "medicament", synonyms: ["biseptol", "sulfametoxazol", "trimetoprim"] },
  { code: "alg.macrolide", labelPatient: "Macrolide (eritromicină, claritromicină)", labelClinical: "Alergie la macrolide", atcCode: "J01F", category: "medicament", synonyms: ["eritromicina", "claritromicina", "azitromicina", "sumamed"] },
  { code: "alg.chinolone", labelPatient: "Chinolone (ciprofloxacină)", labelClinical: "Alergie la fluorochinolone", atcCode: "J01M", category: "medicament", synonyms: ["ciprofloxacina", "levofloxacina", "norfloxacina"] },
  { code: "alg.tetracicline", labelPatient: "Tetracicline (doxiciclină)", labelClinical: "Alergie la tetracicline", atcCode: "J01A", category: "medicament", synonyms: ["doxiciclina", "tetraciclina"] },
  { code: "alg.aminoglicozide", labelPatient: "Aminoglicozide (gentamicină)", labelClinical: "Alergie la aminoglicozide", atcCode: "J01G", category: "medicament", synonyms: ["gentamicina", "amikacina", "streptomicina"] },
  { code: "alg.ains", labelPatient: "Antiinflamatoare (ibuprofen, diclofenac)", labelClinical: "Alergie la AINS", atcCode: "M01A", category: "medicament", synonyms: ["ibuprofen", "diclofenac", "nurofen", "ketoprofen", "algocalmin", "antinevralgic"] },
  { code: "alg.salicilati", labelPatient: "Aspirină", labelClinical: "Alergie la salicilați", atcCode: "N02BA", category: "medicament", synonyms: ["aspirina", "acid acetilsalicilic", "aspenter"] },
  { code: "alg.paracetamol", labelPatient: "Paracetamol", labelClinical: "Alergie la paracetamol", atcCode: "N02BE", category: "medicament", synonyms: ["paracetamol", "panadol", "eferalgan"] },
  { code: "alg.opioide", labelPatient: "Opioide (morfină, codeină)", labelClinical: "Alergie la opioide", atcCode: "N02A", category: "medicament", synonyms: ["morfina", "codeina", "tramadol"] },
  { code: "alg.anestezice_locale", labelPatient: "Anestezice locale (de la dentist)", labelClinical: "Alergie la anestezice locale", atcCode: "N01B", category: "medicament", synonyms: ["xilina", "lidocaina", "novocaina", "anestezic dentar"] },
  { code: "alg.anestezice_generale", labelPatient: "Anestezice generale", labelClinical: "Alergie la anestezice generale", atcCode: "N01A", category: "medicament" },
  { code: "alg.contrast_iodat", labelPatient: "Substanță de contrast iodată (CT, radiografie)", labelClinical: "Alergie la substanțe de contrast iodate", atcCode: "V08A", category: "medicament", synonyms: ["contrast", "iod radiologic"] },
  { code: "alg.contrast_gadoliniu", labelPatient: "Substanță de contrast pentru RMN", labelClinical: "Alergie la contrast cu gadoliniu", atcCode: "V08C", category: "medicament", synonyms: ["gadoliniu", "contrast RMN"] },
  { code: "alg.heparine", labelPatient: "Heparină", labelClinical: "Alergie la heparine", atcCode: "B01AB", category: "medicament", synonyms: ["heparina", "clexane", "enoxaparina"] },
  { code: "alg.insulina", labelPatient: "Insulină", labelClinical: "Alergie la insulină", atcCode: "A10A", category: "medicament" },
  { code: "alg.vaccinuri", labelPatient: "Vaccinuri", labelClinical: "Alergie la vaccinuri", atcCode: "J07", category: "medicament" },

  // Alimente
  { code: "alg.arahide", labelPatient: "Arahide", labelClinical: "Alergie la arahide", category: "aliment", synonyms: ["alune de pamant"] },
  { code: "alg.nuci", labelPatient: "Nuci, alune, migdale", labelClinical: "Alergie la fructe cu coajă lemnoasă", category: "aliment", synonyms: ["nuci", "migdale", "fistic", "caju"] },
  { code: "alg.lapte", labelPatient: "Lapte de vacă", labelClinical: "Alergie la proteinele laptelui de vacă", category: "aliment", synonyms: ["lactate", "lapte"] },
  { code: "alg.ou", labelPatient: "Ou", labelClinical: "Alergie la ou", category: "aliment" },
  { code: "alg.peste", labelPatient: "Pește", labelClinical: "Alergie la pește", category: "aliment" },
  { code: "alg.crustacee", labelPatient: "Fructe de mare (creveți, scoici)", labelClinical: "Alergie la crustacee și moluște", category: "aliment", synonyms: ["creveti", "scoici", "midii"] },
  { code: "alg.gluten", labelPatient: "Gluten / grâu", labelClinical: "Alergie la grâu / gluten", category: "aliment", synonyms: ["gluten", "grau", "faina"] },
  { code: "alg.soia", labelPatient: "Soia", labelClinical: "Alergie la soia", category: "aliment" },
  { code: "alg.susan", labelPatient: "Susan", labelClinical: "Alergie la susan", category: "aliment" },

  // Mediu / inhalatorii
  { code: "alg.polen", labelPatient: "Polen (fân, ambrozie)", labelClinical: "Alergie la polen", category: "mediu", synonyms: ["fan", "ambrozie", "graminee", "febra de fan"] },
  { code: "alg.acarieni", labelPatient: "Praf de casă", labelClinical: "Alergie la acarieni din praful de casă", category: "mediu", synonyms: ["praf", "acarieni"] },
  { code: "alg.mucegai", labelPatient: "Mucegai", labelClinical: "Alergie la fungi / mucegai", category: "mediu" },
  { code: "alg.animale", labelPatient: "Păr de animale (pisică, câine)", labelClinical: "Alergie la epitelii animale", category: "mediu", synonyms: ["pisica", "caine", "par de animale"] },

  // Altele
  { code: "alg.latex", labelPatient: "Latex (mănuși, prezervative)", labelClinical: "Alergie la latex", category: "altele", synonyms: ["latex", "cauciuc"] },
  { code: "alg.venin", labelPatient: "Înțepături de insecte (albină, viespe)", labelClinical: "Alergie la venin de himenoptere", category: "altele", synonyms: ["albina", "viespe", "intepatura"] },
  { code: "alg.nichel", labelPatient: "Nichel (bijuterii)", labelClinical: "Alergie de contact la nichel", category: "altele", synonyms: ["nichel", "bijuterii"] },
  { code: "alg.iod", labelPatient: "Iod (dezinfectant)", labelClinical: "Alergie la iod / povidonă iodată", category: "altele", synonyms: ["betadina", "iod"] },
];

// ---------------------------------------------------------------------------
// allergy_reaction (§4.1) — what happened, recorded alongside the allergen
// ---------------------------------------------------------------------------
const allergyReaction: SeedItem[] = [
  { code: "reac.eruptie", labelPatient: "Erupție pe piele", labelClinical: "Erupție cutanată", synonyms: ["bube", "pete", "eruptie"] },
  { code: "reac.urticarie", labelPatient: "Urticarie (pete umflate, cu mâncărime)", labelClinical: "Urticarie" },
  { code: "reac.prurit", labelPatient: "Mâncărime", labelClinical: "Prurit" },
  { code: "reac.angioedem", labelPatient: "Umflarea feței, buzelor sau limbii", labelClinical: "Angioedem", synonyms: ["edem", "umflare"] },
  { code: "reac.respirator", labelPatient: "Dificultăți de respirație", labelClinical: "Manifestări respiratorii (bronhospasm, dispnee)", synonyms: ["sufocare", "respiratie grea", "wheezing"] },
  { code: "reac.digestiv", labelPatient: "Greață, vărsături sau diaree", labelClinical: "Manifestări digestive" },
  { code: "reac.anafilaxie", labelPatient: "Reacție severă, cu leșin (anafilaxie)", labelClinical: "Anafilaxie", synonyms: ["soc anafilactic", "anafilaxie"] },
  { code: "reac.altele", labelPatient: "Altă reacție", labelClinical: "Altă manifestare" },
];

// ---------------------------------------------------------------------------
// risk_factor (§4.1)
// ---------------------------------------------------------------------------
const riskFactor: SeedItem[] = [
  { code: "rf.fumat_activ", labelPatient: "Fumez", labelClinical: "Fumător activ", icd10Code: "Z72.0", synonyms: ["fumat", "tigari"] },
  // Z86.43 is the ICD-10-AM code ("Istoric personal de tulburare datorită
  // consumului de tutun"). Z87.891 — the code a US-trained reflex reaches for
  // — is ICD-10-CM and does not exist in the AM edition Romania reports
  // against. Caught by the binding validator in scripts/seed-terminology.ts.
  { code: "rf.fumat_fost", labelPatient: "Am fumat în trecut", labelClinical: "Fost fumător", icd10Code: "Z86.43" },
  { code: "rf.fumat_pasiv", labelPatient: "Sunt expus la fumul altora", labelClinical: "Expunere pasivă la fum de tutun" },
  { code: "rf.alcool", labelPatient: "Consum de alcool", labelClinical: "Consum de alcool", icd10Code: "Z72.1" },
  { code: "rf.droguri", labelPatient: "Consum de substanțe", labelClinical: "Consum de substanțe psihoactive", icd10Code: "Z72.2" },
  { code: "rf.sedentarism", labelPatient: "Mă mișc puțin", labelClinical: "Sedentarism", icd10Code: "Z72.3" },
  { code: "rf.alimentatie", labelPatient: "Alimentație dezechilibrată", labelClinical: "Alimentație inadecvată", icd10Code: "Z72.4" },
  { code: "rf.obezitate", labelPatient: "Greutate peste normal", labelClinical: "Exces ponderal / obezitate" },
  { code: "rf.stres", labelPatient: "Stres ridicat", labelClinical: "Stres psihosocial" },
  { code: "rf.somn", labelPatient: "Dorm prost sau puțin", labelClinical: "Tulburări de somn / privare de somn" },
  { code: "rf.expunere_profesionala", labelPatient: "Expunere la locul de muncă (praf, substanțe)", labelClinical: "Expunere profesională" },
  { code: "rf.expunere_zgomot", labelPatient: "Expunere la zgomot", labelClinical: "Expunere cronică la zgomot" },
  { code: "rf.radiatii", labelPatient: "Expunere la radiații", labelClinical: "Expunere la radiații ionizante" },
  { code: "rf.soare", labelPatient: "Expunere frecventă la soare", labelClinical: "Expunere cronică la radiație UV" },
  { code: "rf.calatorii", labelPatient: "Călătorii recente în străinătate", labelClinical: "Călătorie recentă în zonă endemică" },
];

// ---------------------------------------------------------------------------
// immunisation — Romanian national schedule + common optional vaccines
// ⚠️ The national schedule is set by Ministry of Health order and changes.
// Verify against the current *Calendarul Național de Vaccinare* before go-live.
// ---------------------------------------------------------------------------
const immunisation: SeedItem[] = [
  { code: "vac.bcg", labelPatient: "BCG (tuberculoză)", labelClinical: "Vaccin BCG" },
  { code: "vac.hepb", labelPatient: "Hepatita B", labelClinical: "Vaccin hepatitic B" },
  { code: "vac.hexavalent", labelPatient: "Hexavalent (DTPa-VPI-Hib-HepB)", labelClinical: "Vaccin hexavalent", synonyms: ["hexacima", "infanrix hexa"] },
  { code: "vac.dtpa", labelPatient: "DTPa (difterie, tetanos, tuse convulsivă)", labelClinical: "Vaccin diftero-tetano-pertussis acelular" },
  { code: "vac.dt", labelPatient: "dT (difterie, tetanos) - rapel adult", labelClinical: "Vaccin diftero-tetanic tip adult" },
  { code: "vac.vpi", labelPatient: "Poliomielită", labelClinical: "Vaccin polio inactivat" },
  { code: "vac.hib", labelPatient: "Haemophilus influenzae tip b", labelClinical: "Vaccin anti-Hib" },
  { code: "vac.pneumococic", labelPatient: "Pneumococ", labelClinical: "Vaccin pneumococic conjugat", synonyms: ["prevenar", "pneumococ"] },
  { code: "vac.ror", labelPatient: "ROR (rujeolă, oreion, rubeolă)", labelClinical: "Vaccin ROR", synonyms: ["ror", "rujeola", "pojar"] },
  { code: "vac.varicela", labelPatient: "Varicelă (vărsat de vânt)", labelClinical: "Vaccin varicelos" },
  { code: "vac.hepa", labelPatient: "Hepatita A", labelClinical: "Vaccin hepatitic A" },
  { code: "vac.hpv", labelPatient: "HPV (col uterin)", labelClinical: "Vaccin anti-HPV", synonyms: ["hpv", "gardasil"] },
  { code: "vac.rotavirus", labelPatient: "Rotavirus", labelClinical: "Vaccin rotaviral" },
  { code: "vac.meningococic", labelPatient: "Meningococ", labelClinical: "Vaccin meningococic" },
  { code: "vac.gripal", labelPatient: "Gripă (anual)", labelClinical: "Vaccin gripal sezonier", synonyms: ["gripa", "antigripal"] },
  { code: "vac.covid", labelPatient: "COVID-19", labelClinical: "Vaccin anti-SARS-CoV-2" },
  { code: "vac.antitetanic", labelPatient: "Antitetanos (după rană)", labelClinical: "Vaccin/ser antitetanic" },
  { code: "vac.rabic", labelPatient: "Antirabic (după mușcătură)", labelClinical: "Vaccin antirabic" },
  { code: "vac.tbe", labelPatient: "Encefalită de căpușă", labelClinical: "Vaccin anti-encefalită transmisă de căpușe" },
  { code: "vac.febra_galbena", labelPatient: "Febră galbenă (călătorii)", labelClinical: "Vaccin anti-febră galbenă" },
];

// ---------------------------------------------------------------------------
// condition — chronic conditions a patient actually declares, ICD-10 bound.
// Curated, NOT the full 12,573-code nomenclature: a patient picker listing
// every ICD-10 code would be unusable, and the free-text hatch plus the
// uncoded-occurrence counter is the designed path for the tail (§4.4).
// ---------------------------------------------------------------------------
const condition: SeedItem[] = [
  // Cardiovascular
  { code: "cond.htn", labelPatient: "Tensiune arterială mare", labelClinical: "Hipertensiune arterială esențială", icd10Code: "I10", category: "cardiovascular", synonyms: ["hta", "tensiune", "hipertensiune"] },
  { code: "cond.cardiopatie_ischemica", labelPatient: "Boală de inimă (angină, infarct în trecut)", labelClinical: "Cardiopatie ischemică", icd10Code: "I25", category: "cardiovascular", synonyms: ["angina", "infarct"] },
  { code: "cond.fibrilatie_atriala", labelPatient: "Bătăi neregulate ale inimii", labelClinical: "Fibrilație atrială", icd10Code: "I48", category: "cardiovascular", synonyms: ["fibrilatie", "aritmie"] },
  { code: "cond.insuficienta_cardiaca", labelPatient: "Insuficiență cardiacă", labelClinical: "Insuficiență cardiacă", icd10Code: "I50", category: "cardiovascular" },
  { code: "cond.avc", labelPatient: "Accident vascular cerebral (AVC)", labelClinical: "Accident vascular cerebral", icd10Code: "I64", category: "cardiovascular", synonyms: ["avc", "atac cerebral"] },
  { code: "cond.tromboza", labelPatient: "Cheaguri de sânge (tromboză)", labelClinical: "Tromboză venoasă profundă", icd10Code: "I80", category: "cardiovascular" },
  { code: "cond.varice", labelPatient: "Varice", labelClinical: "Varice ale membrelor inferioare", icd10Code: "I83", category: "cardiovascular" },
  // Metabolic
  { code: "cond.dm2", labelPatient: "Diabet (de tip 2)", labelClinical: "Diabet zaharat tip 2", icd10Code: "E11", category: "metabolic", synonyms: ["diabet", "zahar"] },
  { code: "cond.dm1", labelPatient: "Diabet (de tip 1)", labelClinical: "Diabet zaharat tip 1", icd10Code: "E10", category: "metabolic" },
  { code: "cond.dislipidemie", labelPatient: "Colesterol mărit", labelClinical: "Dislipidemie", icd10Code: "E78", category: "metabolic", synonyms: ["colesterol", "trigliceride"] },
  { code: "cond.obezitate", labelPatient: "Obezitate", labelClinical: "Obezitate", icd10Code: "E66", category: "metabolic" },
  { code: "cond.hipotiroidism", labelPatient: "Tiroidă leneșă (hipotiroidie)", labelClinical: "Hipotiroidism", icd10Code: "E03", category: "metabolic", synonyms: ["tiroida", "hipotiroidie"] },
  { code: "cond.hipertiroidism", labelPatient: "Tiroidă hiperactivă", labelClinical: "Hipertiroidism", icd10Code: "E05", category: "metabolic" },
  { code: "cond.guta", labelPatient: "Gută", labelClinical: "Gută", icd10Code: "M10", category: "metabolic" },
  // Respirator
  { code: "cond.astm", labelPatient: "Astm", labelClinical: "Astm bronșic", icd10Code: "J45", category: "respirator" },
  { code: "cond.bpoc", labelPatient: "BPOC (bronșită cronică)", labelClinical: "Bronhopneumopatie obstructivă cronică", icd10Code: "J44", category: "respirator", synonyms: ["bpoc", "bronsita cronica"] },
  { code: "cond.rinita_alergica", labelPatient: "Rinită alergică (febra fânului)", labelClinical: "Rinită alergică", icd10Code: "J30", category: "respirator" },
  { code: "cond.apnee_somn", labelPatient: "Apnee în somn", labelClinical: "Sindrom de apnee în somn", icd10Code: "G47.3", category: "respirator", synonyms: ["sforait", "apnee"] },
  // Digestiv
  { code: "cond.reflux", labelPatient: "Reflux gastric (arsuri)", labelClinical: "Boală de reflux gastroesofagian", icd10Code: "K21", category: "digestiv", synonyms: ["reflux", "arsuri stomac"] },
  { code: "cond.ulcer", labelPatient: "Ulcer", labelClinical: "Ulcer gastric sau duodenal", icd10Code: "K27", category: "digestiv" },
  { code: "cond.colon_iritabil", labelPatient: "Colon iritabil", labelClinical: "Sindrom de intestin iritabil", icd10Code: "K58", category: "digestiv" },
  { code: "cond.boala_crohn", labelPatient: "Boala Crohn", labelClinical: "Boala Crohn", icd10Code: "K50", category: "digestiv" },
  { code: "cond.colita_ulcerativa", labelPatient: "Colită ulcerativă", labelClinical: "Rectocolită ulcero-hemoragică", icd10Code: "K51", category: "digestiv" },
  { code: "cond.hepatita_cronica", labelPatient: "Hepatită cronică", labelClinical: "Hepatită cronică", icd10Code: "K73", category: "digestiv" },
  { code: "cond.ciroza", labelPatient: "Ciroză hepatică", labelClinical: "Ciroză hepatică", icd10Code: "K74", category: "digestiv" },
  { code: "cond.litiaza_biliara", labelPatient: "Pietre la fiere", labelClinical: "Litiază biliară", icd10Code: "K80", category: "digestiv" },
  // Renal / urinar
  { code: "cond.brc", labelPatient: "Boală cronică de rinichi", labelClinical: "Boală renală cronică", icd10Code: "N18", category: "renal", synonyms: ["rinichi", "insuficienta renala"] },
  { code: "cond.litiaza_renala", labelPatient: "Pietre la rinichi", labelClinical: "Litiază renală", icd10Code: "N20", category: "renal" },
  { code: "cond.itu_recurenta", labelPatient: "Infecții urinare repetate", labelClinical: "Infecții urinare recurente", icd10Code: "N39.0", category: "renal" },
  { code: "cond.hbp", labelPatient: "Prostată mărită", labelClinical: "Hiperplazie benignă de prostată", icd10Code: "N40", category: "renal" },
  // Neurologic / psihiatric
  { code: "cond.epilepsie", labelPatient: "Epilepsie", labelClinical: "Epilepsie", icd10Code: "G40", category: "neurologic" },
  { code: "cond.migrena", labelPatient: "Migrenă", labelClinical: "Migrenă", icd10Code: "G43", category: "neurologic" },
  { code: "cond.parkinson", labelPatient: "Boala Parkinson", labelClinical: "Boala Parkinson", icd10Code: "G20", category: "neurologic" },
  { code: "cond.scleroza_multipla", labelPatient: "Scleroză multiplă", labelClinical: "Scleroză multiplă", icd10Code: "G35", category: "neurologic" },
  { code: "cond.dementa", labelPatient: "Demență / Alzheimer", labelClinical: "Demență", icd10Code: "F03", category: "neurologic", synonyms: ["alzheimer", "dementa"] },
  { code: "cond.depresie", labelPatient: "Depresie", labelClinical: "Tulburare depresivă", icd10Code: "F32", category: "psihiatric" },
  { code: "cond.anxietate", labelPatient: "Anxietate", labelClinical: "Tulburare anxioasă", icd10Code: "F41", category: "psihiatric" },
  { code: "cond.bipolar", labelPatient: "Tulburare bipolară", labelClinical: "Tulburare afectivă bipolară", icd10Code: "F31", category: "psihiatric" },
  // Musculo-scheletal
  { code: "cond.artroza", labelPatient: "Artroză", labelClinical: "Artroză", icd10Code: "M19", category: "musculoscheletal", synonyms: ["artroza", "uzura articulatii"] },
  { code: "cond.poliartrita", labelPatient: "Poliartrită reumatoidă", labelClinical: "Poliartrită reumatoidă", icd10Code: "M06", category: "musculoscheletal", synonyms: ["reumatism"] },
  { code: "cond.osteoporoza", labelPatient: "Osteoporoză", labelClinical: "Osteoporoză", icd10Code: "M81", category: "musculoscheletal" },
  { code: "cond.lombalgie", labelPatient: "Dureri de spate cronice", labelClinical: "Lombalgie cronică", icd10Code: "M54.5", category: "musculoscheletal" },
  { code: "cond.hernie_disc", labelPatient: "Hernie de disc", labelClinical: "Hernie de disc", icd10Code: "M51", category: "musculoscheletal" },
  // Alte
  { code: "cond.anemie", labelPatient: "Anemie", labelClinical: "Anemie", icd10Code: "D64", category: "hematologic" },
  { code: "cond.psoriazis", labelPatient: "Psoriazis", labelClinical: "Psoriazis", icd10Code: "L40", category: "dermatologic" },
  { code: "cond.dermatita_atopica", labelPatient: "Eczemă / dermatită atopică", labelClinical: "Dermatită atopică", icd10Code: "L20", category: "dermatologic", synonyms: ["eczema"] },
  { code: "cond.glaucom", labelPatient: "Glaucom", labelClinical: "Glaucom", icd10Code: "H40", category: "oftalmologic" },
  { code: "cond.cataracta", labelPatient: "Cataractă", labelClinical: "Cataractă", icd10Code: "H25", category: "oftalmologic" },
  { code: "cond.cancer", labelPatient: "Cancer (în tratament sau în trecut)", labelClinical: "Neoplazie malignă", icd10Code: "C80", category: "oncologic", synonyms: ["cancer", "tumora", "neoplasm"] },
  { code: "cond.hiv", labelPatient: "Infecție HIV", labelClinical: "Infecție HIV", icd10Code: "B24", category: "infectios" },
  { code: "cond.tuberculoza", labelPatient: "Tuberculoză (în trecut)", labelClinical: "Tuberculoză", icd10Code: "A16", category: "infectios", synonyms: ["tbc"] },
];

// ---------------------------------------------------------------------------
// family_condition — the groups that matter in family history (§4.1).
// Deliberately coarser than `condition`: a patient rarely knows a relative's
// exact diagnosis, and forcing precision produces confident wrong data.
// ---------------------------------------------------------------------------
const familyCondition: SeedItem[] = [
  { code: "fam.cardiovascular", labelPatient: "Boli de inimă", labelClinical: "Afecțiuni cardiovasculare", icd10Code: "I25", category: "cardiovascular" },
  { code: "fam.infarct_precoce", labelPatient: "Infarct la vârstă tânără (sub 55 ani)", labelClinical: "Infarct miocardic precoce în familie", icd10Code: "I21", category: "cardiovascular" },
  { code: "fam.htn", labelPatient: "Tensiune mare", labelClinical: "Hipertensiune arterială", icd10Code: "I10", category: "cardiovascular" },
  { code: "fam.avc", labelPatient: "Accident vascular cerebral", labelClinical: "Accident vascular cerebral", icd10Code: "I64", category: "cardiovascular" },
  { code: "fam.diabet", labelPatient: "Diabet", labelClinical: "Diabet zaharat", icd10Code: "E11", category: "metabolic" },
  { code: "fam.obezitate", labelPatient: "Obezitate", labelClinical: "Obezitate", icd10Code: "E66", category: "metabolic" },
  { code: "fam.tiroida", labelPatient: "Boli de tiroidă", labelClinical: "Afecțiuni tiroidiene", icd10Code: "E07", category: "metabolic" },
  { code: "fam.cancer_san", labelPatient: "Cancer de sân", labelClinical: "Neoplasm mamar", icd10Code: "C50", category: "oncologic" },
  { code: "fam.cancer_colon", labelPatient: "Cancer de colon", labelClinical: "Neoplasm colorectal", icd10Code: "C18", category: "oncologic" },
  { code: "fam.cancer_prostata", labelPatient: "Cancer de prostată", labelClinical: "Neoplasm de prostată", icd10Code: "C61", category: "oncologic" },
  { code: "fam.cancer_ovar", labelPatient: "Cancer ovarian", labelClinical: "Neoplasm ovarian", icd10Code: "C56", category: "oncologic" },
  { code: "fam.cancer_pulmonar", labelPatient: "Cancer pulmonar", labelClinical: "Neoplasm bronhopulmonar", icd10Code: "C34", category: "oncologic" },
  { code: "fam.cancer_altul", labelPatient: "Alt tip de cancer", labelClinical: "Altă neoplazie malignă", icd10Code: "C80", category: "oncologic" },
  { code: "fam.depresie", labelPatient: "Depresie", labelClinical: "Tulburare depresivă", icd10Code: "F32", category: "psihiatric" },
  { code: "fam.bipolar_schizo", labelPatient: "Boală psihică severă", labelClinical: "Tulburare bipolară / schizofrenie", icd10Code: "F31", category: "psihiatric" },
  { code: "fam.suicid", labelPatient: "Suicid în familie", labelClinical: "Suicid în antecedentele familiale", category: "psihiatric" },
  { code: "fam.alzheimer", labelPatient: "Demență / Alzheimer", labelClinical: "Demență", icd10Code: "F03", category: "neurologic" },
  { code: "fam.epilepsie", labelPatient: "Epilepsie", labelClinical: "Epilepsie", icd10Code: "G40", category: "neurologic" },
  { code: "fam.astm_alergii", labelPatient: "Astm sau alergii", labelClinical: "Atopie familială", icd10Code: "J45", category: "respirator" },
  { code: "fam.boli_renale", labelPatient: "Boli de rinichi", labelClinical: "Afecțiuni renale", icd10Code: "N18", category: "renal" },
  { code: "fam.boli_autoimune", labelPatient: "Boli autoimune", labelClinical: "Afecțiuni autoimune", category: "imunologic" },
  { code: "fam.boli_genetice", labelPatient: "Boli genetice cunoscute", labelClinical: "Afecțiuni genetice cunoscute", category: "genetic" },
];

// ---------------------------------------------------------------------------
// procedure — deliberately EMPTY in this seed.
// The spec binds it to "internal (+ CNAS code where reimbursed)" and the CNAS
// procedure nomenclature is not in the repository (open input I-3). Seeding
// unbound guesses into a list whose whole purpose is stable coding would be
// worse than leaving it to the free-text hatch until the codes arrive.
// ---------------------------------------------------------------------------

export const TERMINOLOGY_SEED: Record<string, SeedItem[]> = {
  allergen,
  allergy_reaction: allergyReaction,
  risk_factor: riskFactor,
  immunisation,
  condition,
  family_condition: familyCondition,
};

export const SEED_SOURCE = "platform_seed_v1";
