// Seeded Romanian urgency keywords (TASK-050, FR-017). Matched by
// src/features/reception/triage.ts after diacritic/punctuation
// normalization, so the diacritics-less canonical forms below also catch
// "durere în piept", "mă sufoc", cedilla-vs-comma ș/ţ variants, etc.
// Multi-word entries match as whole-word phrases.
//
// This list is a SAFETY FLOOR, deliberately biased toward clear emergency
// language (the word "urgent" alone is NOT here — "vreau urgent o
// programare" is booking talk, not chest pain). Per-practice extensions are
// appended from tier1.practices.settings.triageKeywords (additions free;
// removals of these seeds require typed confirmation — Phase 7 UI, TASK-083).
export const TRIAGE_KEYWORDS_RO: readonly string[] = [
  // Chest pain / cardiac
  "durere in piept",
  "dureri in piept",
  "durere de piept",
  "durerea in piept",
  "ma doare pieptul",
  "ma doare inima",
  "presiune in piept",
  "junghi in piept",
  "durere toracica",
  "infarct",
  "atac de cord",
  "stop cardiac",

  // Breathing
  "nu pot respira",
  "nu pot sa respir",
  "nu mai pot respira",
  "nu poate respira",
  "nu mai respira",
  "respir greu",
  "respira greu",
  "greu de respirat",
  "ma sufoc",
  "se sufoca",
  "sufocare",
  "nu am aer",
  "nu are aer",
  "lipsa de aer",
  "criza de astm",

  // Consciousness
  "lesin",
  "lesinat",
  "lesinata",
  "a lesinat",
  "inconstient",
  "inconstienta",
  "nu raspunde",
  "pierdut cunostinta",
  "pierdere de cunostinta",

  // Bleeding
  "hemoragie",
  "sangerare abundenta",
  "sangerare puternica",
  "sangerare masiva",
  "sangereaza mult",
  "nu se opreste sangele",
  "pierde mult sange",
  "varsa sange",
  "vomita sange",
  "vomit sange",
  "tuseste sange",

  // Stroke signs
  "avc",
  "accident vascular",
  "gura stramba",
  "nu poate vorbi",
  "nu mai poate vorbi",
  "paralizie",
  "paralizat",
  "paralizata",
  "amorteala brusca",

  // Seizures / anaphylaxis / poisoning
  "convulsii",
  "criza epileptica",
  "soc anafilactic",
  "reactie alergica severa",
  "alergie severa",
  "otravire",
  "intoxicatie",
  "supradoza",
];
