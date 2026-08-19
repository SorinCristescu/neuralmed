// Romanian medical specialty and competence catalogue (W1, migration 0059).
// Spec: docs/patient-record-implementation-en.md §9 (:1040-1065).
//
// ⚠️ VERIFY BEFORE GO-LIVE (open input I-4). The spec states this plainly at
// :1042: the list "reflects the established structure, not a legally certified
// extract", and it is amended by ministerial order. Check against the current
// Ministry of Health nomenclature before a practice relies on it for CNAS
// reporting.
//
// ⚠️ `cnasCode` is EMPTY throughout (open input I-3). The CNAS/SIUI specialty
// codes are not in this repository and are not guessable — a wrong code is a
// rejected report, not a cosmetic defect. The column exists; it is populated
// when the nomenclature arrives.
//
// MODELLING NOTE (spec :1065): paediatric variants and subspecialties use
// `parentCode`. A physician profile carries one primary specialty plus optional
// secondary specialties and competences, and this drives which templates are
// OFFERED — never which templates are allowed.

export type SeedSpecialty = {
  /** Stable internal code. Identity — not the CNAS code. */
  code: string;
  nameRo: string;
  nameEn?: string;
  category: "clinical" | "pediatric" | "surgical" | "paraclinical" | "dental" | "pharmacy";
  /** Subspecialty or paediatric variant of another specialty. */
  parentCode?: string;
  isPediatric?: boolean;
};

// §9.1 Clinical specialties
const clinical: SeedSpecialty[] = [
  { code: "alergologie", nameRo: "Alergologie și imunologie clinică", nameEn: "Allergology and clinical immunology", category: "clinical" },
  { code: "ati", nameRo: "Anestezie și terapie intensivă", nameEn: "Anaesthesia and intensive care", category: "clinical" },
  { code: "cardiologie", nameRo: "Cardiologie", nameEn: "Cardiology", category: "clinical" },
  { code: "farmacologie_clinica", nameRo: "Farmacologie clinică", nameEn: "Clinical pharmacology", category: "clinical" },
  { code: "dermatovenerologie", nameRo: "Dermatovenerologie", nameEn: "Dermatovenerology", category: "clinical" },
  { code: "diabet", nameRo: "Diabet zaharat, nutriție și boli metabolice", nameEn: "Diabetes, nutrition and metabolic diseases", category: "clinical" },
  { code: "medicina_urgenta", nameRo: "Medicină de urgență", nameEn: "Emergency medicine", category: "clinical" },
  { code: "endocrinologie", nameRo: "Endocrinologie", nameEn: "Endocrinology", category: "clinical" },
  { code: "medicina_familie", nameRo: "Medicină de familie", nameEn: "Family medicine", category: "clinical" },
  { code: "gastroenterologie", nameRo: "Gastroenterologie", nameEn: "Gastroenterology", category: "clinical" },
  { code: "geriatrie", nameRo: "Geriatrie și gerontologie", nameEn: "Geriatrics and gerontology", category: "clinical" },
  { code: "hematologie", nameRo: "Hematologie", nameEn: "Haematology", category: "clinical" },
  { code: "boli_infectioase", nameRo: "Boli infecțioase", nameEn: "Infectious diseases", category: "clinical" },
  { code: "medicina_interna", nameRo: "Medicină internă", nameEn: "Internal medicine", category: "clinical" },
  { code: "genetica_medicala", nameRo: "Genetică medicală", nameEn: "Medical genetics", category: "clinical" },
  { code: "oncologie_medicala", nameRo: "Oncologie medicală", nameEn: "Medical oncology", category: "clinical" },
  { code: "recuperare_medicala", nameRo: "Medicină fizică și de reabilitare", nameEn: "Medical rehabilitation", category: "clinical" },
  { code: "nefrologie", nameRo: "Nefrologie", nameEn: "Nephrology", category: "clinical" },
  { code: "neonatologie", nameRo: "Neonatologie", nameEn: "Neonatology", category: "clinical" },
  { code: "neurologie", nameRo: "Neurologie", nameEn: "Neurology", category: "clinical" },
  { code: "medicina_muncii", nameRo: "Medicina muncii", nameEn: "Occupational medicine", category: "clinical" },
  { code: "pediatrie", nameRo: "Pediatrie", nameEn: "Paediatrics", category: "clinical", isPediatric: true },
  { code: "pneumologie", nameRo: "Pneumologie", nameEn: "Pneumology", category: "clinical" },
  { code: "psihiatrie", nameRo: "Psihiatrie", nameEn: "Psychiatry", category: "clinical" },
  { code: "radioterapie", nameRo: "Radioterapie", nameEn: "Radiotherapy", category: "clinical" },
  { code: "reumatologie", nameRo: "Reumatologie", nameEn: "Rheumatology", category: "clinical" },
  { code: "medicina_sportiva", nameRo: "Medicină sportivă", nameEn: "Sports medicine", category: "clinical" },
  { code: "expertiza_capacitate_munca", nameRo: "Expertiza medicală a capacității de muncă", nameEn: "Work capacity medical expertise", category: "clinical" },
];

// §9.2 Paediatric specialties — subspecialties of their adult parent
const pediatric: SeedSpecialty[] = [
  { code: "cardiologie_pediatrica", nameRo: "Cardiologie pediatrică", nameEn: "Paediatric cardiology", category: "pediatric", parentCode: "cardiologie", isPediatric: true },
  { code: "endocrinologie_pediatrica", nameRo: "Endocrinologie pediatrică", nameEn: "Paediatric endocrinology", category: "pediatric", parentCode: "endocrinologie", isPediatric: true },
  { code: "gastroenterologie_pediatrica", nameRo: "Gastroenterologie pediatrică", nameEn: "Paediatric gastroenterology", category: "pediatric", parentCode: "gastroenterologie", isPediatric: true },
  { code: "onco_hematologie_pediatrica", nameRo: "Hematologie și oncologie pediatrică", nameEn: "Paediatric haematology and oncology", category: "pediatric", parentCode: "hematologie", isPediatric: true },
  { code: "nefrologie_pediatrica", nameRo: "Nefrologie pediatrică", nameEn: "Paediatric nephrology", category: "pediatric", parentCode: "nefrologie", isPediatric: true },
  { code: "neurologie_pediatrica", nameRo: "Neurologie pediatrică", nameEn: "Paediatric neurology", category: "pediatric", parentCode: "neurologie", isPediatric: true },
  { code: "pneumologie_pediatrica", nameRo: "Pneumologie pediatrică", nameEn: "Paediatric pneumology", category: "pediatric", parentCode: "pneumologie", isPediatric: true },
  { code: "psihiatrie_pediatrica", nameRo: "Psihiatrie pediatrică", nameEn: "Paediatric psychiatry", category: "pediatric", parentCode: "psihiatrie", isPediatric: true },
  { code: "reumatologie_pediatrica", nameRo: "Reumatologie pediatrică", nameEn: "Paediatric rheumatology", category: "pediatric", parentCode: "reumatologie", isPediatric: true },
];

// §9.3 Surgical specialties
const surgical: SeedSpecialty[] = [
  { code: "chirurgie_cardiovasculara", nameRo: "Chirurgie cardiovasculară", nameEn: "Cardiovascular surgery", category: "surgical" },
  { code: "chirurgie_generala", nameRo: "Chirurgie generală", nameEn: "General surgery", category: "surgical" },
  { code: "neurochirurgie", nameRo: "Neurochirurgie", nameEn: "Neurosurgery", category: "surgical" },
  { code: "obstetrica_ginecologie", nameRo: "Obstetrică-ginecologie", nameEn: "Obstetrics and gynaecology", category: "surgical" },
  { code: "oftalmologie", nameRo: "Oftalmologie", nameEn: "Ophthalmology", category: "surgical" },
  { code: "chirurgie_omf", nameRo: "Chirurgie orală și maxilo-facială", nameEn: "Oral and maxillofacial surgery", category: "surgical" },
  { code: "ortopedie_traumatologie", nameRo: "Ortopedie și traumatologie", nameEn: "Orthopaedics and traumatology", category: "surgical" },
  { code: "orl", nameRo: "Otorinolaringologie", nameEn: "Otorhinolaryngology", category: "surgical" },
  { code: "ortopedie_pediatrica", nameRo: "Ortopedie pediatrică", nameEn: "Paediatric orthopaedics", category: "surgical", parentCode: "ortopedie_traumatologie", isPediatric: true },
  { code: "chirurgie_pediatrica", nameRo: "Chirurgie pediatrică", nameEn: "Paediatric surgery", category: "surgical", parentCode: "chirurgie_generala", isPediatric: true },
  { code: "chirurgie_plastica", nameRo: "Chirurgie plastică, estetică și microchirurgie reconstructivă", nameEn: "Plastic and reconstructive surgery", category: "surgical" },
  { code: "chirurgie_toracica", nameRo: "Chirurgie toracică", nameEn: "Thoracic surgery", category: "surgical" },
  { code: "urologie", nameRo: "Urologie", nameEn: "Urology", category: "surgical" },
  { code: "chirurgie_vasculara", nameRo: "Chirurgie vasculară", nameEn: "Vascular surgery", category: "surgical" },
];

// §9.4 Paraclinical specialties
const paraclinical: SeedSpecialty[] = [
  { code: "anatomie_patologica", nameRo: "Anatomie patologică", nameEn: "Anatomical pathology", category: "paraclinical" },
  { code: "epidemiologie", nameRo: "Epidemiologie", nameEn: "Epidemiology", category: "paraclinical" },
  { code: "igiena", nameRo: "Igienă", nameEn: "Hygiene", category: "paraclinical" },
  { code: "medicina_laborator", nameRo: "Medicină de laborator", nameEn: "Laboratory medicine", category: "paraclinical" },
  { code: "medicina_legala", nameRo: "Medicină legală", nameEn: "Legal medicine", category: "paraclinical" },
  { code: "microbiologie_medicala", nameRo: "Microbiologie medicală", nameEn: "Medical microbiology", category: "paraclinical" },
  { code: "medicina_nucleara", nameRo: "Medicină nucleară", nameEn: "Nuclear medicine", category: "paraclinical" },
  { code: "sanatate_publica", nameRo: "Sănătate publică și management", nameEn: "Public health and management", category: "paraclinical" },
  { code: "radiologie_imagistica", nameRo: "Radiologie și imagistică medicală", nameEn: "Radiology and medical imaging", category: "paraclinical" },
];

// §9.5 Dental medicine
const dental: SeedSpecialty[] = [
  { code: "medicina_dentara", nameRo: "Medicină dentară generală", nameEn: "General dentistry", category: "dental" },
  { code: "chirurgie_dento_alveolara", nameRo: "Chirurgie dento-alveolară", nameEn: "Dento-alveolar surgery", category: "dental", parentCode: "medicina_dentara" },
  { code: "endodontie", nameRo: "Endodonție", nameEn: "Endodontics", category: "dental", parentCode: "medicina_dentara" },
  { code: "ortodontie", nameRo: "Ortodonție și ortopedie dento-facială", nameEn: "Orthodontics", category: "dental", parentCode: "medicina_dentara" },
  { code: "pedodontie", nameRo: "Pedodonție", nameEn: "Paediatric dentistry", category: "dental", parentCode: "medicina_dentara", isPediatric: true },
  { code: "parodontologie", nameRo: "Parodontologie", nameEn: "Periodontology", category: "dental", parentCode: "medicina_dentara" },
  { code: "protetica_dentara", nameRo: "Protetică dentară", nameEn: "Prosthetic dentistry", category: "dental", parentCode: "medicina_dentara" },
];

// §9.6 Pharmacy
const pharmacy: SeedSpecialty[] = [
  { code: "farmacie_generala", nameRo: "Farmacie generală", nameEn: "General pharmacy", category: "pharmacy" },
  { code: "farmacie_clinica", nameRo: "Farmacie clinică", nameEn: "Clinical pharmacy", category: "pharmacy", parentCode: "farmacie_generala" },
  { code: "laborator_farmaceutic", nameRo: "Laborator farmaceutic", nameEn: "Pharmaceutical laboratory", category: "pharmacy", parentCode: "farmacie_generala" },
];

export const SPECIALTY_SEED: SeedSpecialty[] = [
  ...clinical,
  ...pediatric,
  ...surgical,
  ...paraclinical,
  ...dental,
  ...pharmacy,
];

// §9.7 Complementary competences (*atestate de studii complementare*).
// Not specialties, but they change what a physician documents.
export type SeedCompetence = { code: string; nameRo: string; appliesTo: string[] };

export const COMPETENCE_SEED: SeedCompetence[] = [
  { code: "eco_generala", nameRo: "Ecografie generală", appliesTo: ["medicina_interna", "medicina_familie", "gastroenterologie", "nefrologie", "obstetrica_ginecologie"] },
  { code: "eco_cardiaca", nameRo: "Ecocardiografie", appliesTo: ["cardiologie", "medicina_interna", "cardiologie_pediatrica"] },
  { code: "eco_vasculara", nameRo: "Ecografie vasculară", appliesTo: ["cardiologie", "chirurgie_vasculara", "neurologie"] },
  { code: "endoscopie_digestiva", nameRo: "Endoscopie digestivă", appliesTo: ["gastroenterologie", "chirurgie_generala", "medicina_interna"] },
  { code: "bronhoscopie", nameRo: "Bronhoscopie", appliesTo: ["pneumologie", "chirurgie_toracica", "ati"] },
  { code: "cardiologie_interventionala", nameRo: "Cardiologie intervențională", appliesTo: ["cardiologie"] },
  { code: "electrofiziologie", nameRo: "Electrofiziologie și cardiostimulare", appliesTo: ["cardiologie"] },
  { code: "picior_diabetic", nameRo: "Îngrijirea piciorului diabetic", appliesTo: ["diabet", "chirurgie_generala"] },
  { code: "ingrijiri_paliative", nameRo: "Îngrijiri paliative", appliesTo: ["oncologie_medicala", "medicina_familie", "medicina_interna", "geriatrie"] },
  { code: "managementul_durerii", nameRo: "Managementul durerii", appliesTo: ["ati", "neurologie", "oncologie_medicala"] },
  { code: "somnologie", nameRo: "Somnologie", appliesTo: ["pneumologie", "neurologie", "psihiatrie"] },
  { code: "acupunctura", nameRo: "Acupunctură", appliesTo: ["medicina_familie", "recuperare_medicala"] },
  { code: "homeopatie", nameRo: "Homeopatie", appliesTo: ["medicina_familie"] },
  { code: "medicina_manuala", nameRo: "Medicină manuală", appliesTo: ["recuperare_medicala", "ortopedie_traumatologie"] },
  { code: "apifitoterapie", nameRo: "Apifitoterapie", appliesTo: ["medicina_familie"] },
  { code: "medicina_estetica", nameRo: "Medicină estetică", appliesTo: ["dermatovenerologie", "chirurgie_plastica"] },
  { code: "nutritie_clinica", nameRo: "Nutriție clinică", appliesTo: ["diabet", "gastroenterologie", "medicina_interna"] },
  { code: "consiliere_genetica", nameRo: "Consiliere genetică", appliesTo: ["genetica_medicala", "obstetrica_ginecologie"] },
  { code: "management_medical", nameRo: "Management medical", appliesTo: ["sanatate_publica"] },
  { code: "telemedicina", nameRo: "Telemedicină", appliesTo: [] },
];

export const SPECIALTY_SEED_SOURCE = "platform_seed_v1";
