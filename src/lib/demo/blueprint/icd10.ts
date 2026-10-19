// Every ICD-10 code the demo blueprint may use. Each one was checked against
// tier1.icd10_codes (db/seeds/icd10-ro-full.csv): the scribe and the
// confirm path re-validate codes against that table, so a code missing there
// is a broken demo. Note `I48`, not `I48.0` / `I48.9`: neither exists.
//
// The labels are a fallback only: the seeder resolves labels from
// tier1.icd10_codes (as the app does) and uses these when the reference
// table is empty. tests/unit/demo-blueprint.test.ts asserts every code in the
// blueprint is listed here.

export const DEMO_ICD10: Record<string, string> = {
  "B15.9": "Hepatită A fără comă hepatică",
  "D50.9": "Anemie prin carență de fier, nespecificată",
  "E03.9": "Hipotiroidie, nespecificată",
  "E11.9": "Diabet zaharat tip 2 fără complicații",
  "E11.65": "Diabet zaharat tip 2 cu control slab",
  "E55.9": "Carență de vitamina D, nespecificată",
  "E66.0": "Obezitate datorită unui exces caloric",
  "E66.9": "Obezitate, nespecificată",
  "E78.0": "Hipercolesterolemie esențială",
  "E78.2": "Hiperlipidemie mixtă",
  "E78.5": "Hiperlipidemie, nespecificată",
  "E79.0": "Hiperuricemie fără semne de artrită inflamatorie sau boală tofacee",
  "G43.9": "Migrenă, nespecificată",
  "G47.0": "Tulburări de adormire și menținere a somnului",
  "G47.3": "Apnee de somn",
  "H66.9": "Otită medie, nespecificată",
  I10: "Hipertensiune esențială (primară)",
  "I11.9": "Cardiopatie hipertensivă fără insuficiență",
  "I20.8": "Alte forme de angină pectorală",
  "I25.1": "Cardiopatie aterosclerotică",
  "I25.2": "Infarct miocardic vechi",
  "I34.1": "Prolaps (valvă) mitral",
  "I35.0": "Stenoză (valvă) aortică",
  I48: "Fibrilație atrială și flutter",
  "I49.1": "Depolarizare atrială prematură",
  "I50.0": "Insuficiență cardiacă congestivă",
  "J06.9": "Infecții acute ale căilor respiratorii superioare, nespecificate",
  "J18.9": "Pneumonie, nespecificată",
  "J20.9": "Bronșită acută, nespecificată",
  "J30.1": "Rinită alergică datorită polenului",
  "J45.9": "Astm, nespecificat",
  "K21.9": "Boala refluxului gastro-esofagian fără esofagită",
  "K80.2": "Calcul al veziculei biliare fără colecistită",
  "M17.9": "Gonartroză, nespecificată",
  "M54.5": "Dorsalgie joasă",
  N40: "Hiperplazia prostatei",
  "N39.0": "Infecția tractului urinar, cu localizare nespecificată",
  "R00.0": "Tahicardie, nespecificată",
  "R00.2": "Palpitații",
  "R07.4": "Durere în piept, nespecificată",
  "Z00.0": "Examinare medicală generală",
  "Z00.1": "Examinare de rutină a copilului",
  "Z27.1": "Necesitatea imunizării DTP",
  "Z27.4": "Necesitatea imunizării ROR",
  "Z72.0": "Folosirea tutunului, în prezent",
  "Z95.5": "Prezența de implant și grefă de angioplastie coronariană",
};
