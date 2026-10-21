import { COMPANY } from "./company";
import { SUBPROCESSORS } from "./subprocessors";
import type { LegalDoc } from "./types";

// Acordul de prelucrare a datelor — GDPR Art. 28(3). Annex 1 to the Terms.
// Practice = controller, NeuralMed = processor. Mirrors the facts in
// docs/compliance/{dpia,dpa-register}.md and docs/runbooks/{gdpr-requests,
// offboarding-export,data-breach}.md; change those and this together.
// Draft for counsel review.

export const DPA: LegalDoc = {
  slug: "dpa",
  chip: { ro: "DPA", en: "DPA" },
  title: { ro: "Acordul de prelucrare a datelor", en: "Data processing agreement" },
  lead: {
    ro: "Anexa 1 la Termeni și condiții. Stabilește cum prelucrează NeuralMed datele pacienților și ale personalului în numele cabinetului, conform art. 28 GDPR.",
    en: "Annex 1 to the Terms and conditions. It sets out how NeuralMed processes patient and staff data on the practice's behalf, under GDPR Art. 28.",
  },
  sections: [
    {
      id: "parti",
      title: { ro: "1. Părți și roluri", en: "1. Parties and roles" },
      blocks: [
        {
          p: {
            ro: `Cabinetul este operatorul datelor. ${COMPANY.name} („NeuralMed”) este persoana împuternicită și prelucrează datele doar în numele Cabinetului. Acordul se aplică pe toată durata abonamentului și până la ștergerea sau returnarea datelor.`,
            en: `The Practice is the data controller. ${COMPANY.name} ("NeuralMed") is the processor and processes the data only on the Practice's behalf. This agreement applies for the whole subscription and until the data is deleted or returned.`,
          },
        },
      ],
    },
    {
      id: "detalii",
      title: { ro: "2. Detaliile prelucrării", en: "2. Details of the processing" },
      blocks: [
        {
          table: {
            head: [
              { ro: "Element", en: "Item" },
              { ro: "Descriere", en: "Description" },
            ],
            rows: [
              [
                { ro: "Scop", en: "Purpose" },
                { ro: "Furnizarea platformei: programări, recepție automată, formulare, documentarea consultației, documente medicale, facturare, rapoarte.", en: "Providing the platform: scheduling, automated reception, forms, consultation documentation, medical documents, invoicing, reports." },
              ],
              [
                { ro: "Natura prelucrării", en: "Nature of processing" },
                { ro: "Stocare, organizare, transcriere audio, structurare automată propusă medicului, transmitere de mesaje, generare de documente, export.", en: "Storage, organisation, audio transcription, automatic structuring proposed to the physician, messaging, document generation, export." },
              ],
              [
                { ro: "Persoane vizate", en: "Data subjects" },
                { ro: "Pacienții Cabinetului și persoanele care îl contactează; personalul Cabinetului.", en: "The Practice's patients and people contacting it; the Practice's staff." },
              ],
              [
                { ro: "Categorii de date", en: "Data categories" },
                { ro: "Date de identificare și contact (nume, telefon, e-mail, CNP când e necesar), programări, mesaje, formulare completate, consimțăminte, date conturi personal.", en: "Identity and contact data (name, phone, e-mail, national ID number when required), appointments, messages, completed forms, consents, staff account data." },
              ],
              [
                { ro: "Categorii speciale (art. 9)", en: "Special categories (Art. 9)" },
                { ro: "Date privind sănătatea: înregistrări audio ale consultațiilor, transcrieri, note clinice, diagnostice, rețete, rezultate de laborator, răspunsuri la chestionare.", en: "Health data: consultation audio recordings, transcripts, clinical notes, diagnoses, prescriptions, lab results, questionnaire answers." },
              ],
              [
                { ro: "Durată", en: "Duration" },
                { ro: "Pe durata abonamentului, plus perioada de export și ștergere de la secțiunea 9.", en: "For the subscription, plus the export and deletion period in section 9." },
              ],
            ],
          },
        },
      ],
    },
    {
      id: "instructiuni",
      title: { ro: "3. Instrucțiunile Cabinetului", en: "3. The Practice's instructions" },
      blocks: [
        {
          p: {
            ro: "NeuralMed prelucrează datele doar pe baza instrucțiunilor documentate ale Cabinetului: acești termeni, setările pe care Cabinetul le face în platformă și cererile scrise trimise la adresa de suport. Dacă o instrucțiune pare să încalce legea, NeuralMed anunță imediat Cabinetul. NeuralMed nu folosește datele în scop propriu și nu le folosește pentru a antrena modele de inteligență artificială.",
            en: "NeuralMed processes the data only on the Practice's documented instructions: these terms, the settings the Practice makes in the platform and written requests sent to the support address. If an instruction appears to break the law, NeuralMed tells the Practice immediately. NeuralMed does not use the data for its own purposes or to train artificial intelligence models.",
          },
        },
      ],
    },
    {
      id: "confidentialitate",
      title: { ro: "4. Confidențialitate", en: "4. Confidentiality" },
      blocks: [
        {
          p: {
            ro: "Persoanele din NeuralMed care pot accesa datele sunt obligate la confidențialitate și primesc acces doar dacă au nevoie pentru a furniza serviciul. Accesul la datele medicale este înregistrat în jurnalul de audit.",
            en: "People at NeuralMed who can access the data are bound by confidentiality and get access only when needed to provide the service. Access to health data is recorded in the audit log.",
          },
        },
      ],
    },
    {
      id: "securitate",
      title: { ro: "5. Măsuri de securitate (art. 32)", en: "5. Security measures (Art. 32)" },
      blocks: [
        {
          list: [
            { ro: "Stocare în Uniunea Europeană; criptare în tranzit (TLS) și la stocare.", en: "Storage in the European Union; encryption in transit (TLS) and at rest." },
            { ro: "Datele fiecărui cabinet sunt izolate în baza de date (row-level security), verificat automat de teste la fiecare schimbare de cod.", en: "Each practice's data is isolated in the database (row-level security), checked automatically by tests on every code change." },
            { ro: "Datele medicale sunt separate de cele administrative, cu roluri de acces distincte; notele clinice sunt vizibile doar medicului curant.", en: "Health data is separated from administrative data, with distinct access roles; clinical notes are visible only to the treating physician." },
            { ro: "Jurnal de audit care nu poate fi modificat, scris înainte de orice acces la date medicale.", en: "An audit log that cannot be altered, written before any access to health data." },
            { ro: "Minimizarea datelor trimise furnizorilor de inteligență artificială; mesajele tehnice, statisticile și rapoartele de eroare nu conțin date medicale.", en: "Minimising the data sent to artificial intelligence providers; job messages, statistics and error reports contain no health data." },
            { ro: "Nicio propunere generată automat nu intră în fișă fără confirmarea medicului.", en: "No automatically generated proposal enters the record without the physician's confirmation." },
            { ro: "Copii de siguranță zilnice și o procedură documentată de restaurare.", en: "Daily backups and a documented restore procedure." },
          ],
        },
      ],
    },
    {
      id: "subprocesatori",
      title: { ro: "6. Subprocesatori", en: "6. Sub-processors" },
      blocks: [
        {
          p: {
            ro: "Cabinetul autorizează NeuralMed să folosească subprocesatorii de mai jos. NeuralMed le impune prin contract aceleași obligații de protecție a datelor și răspunde pentru ei. Orice subprocesator nou se anunță cu cel puțin 30 de zile înainte; Cabinetul se poate opune, iar dacă nu se găsește o soluție, poate înceta contractul fără penalități.",
            en: "The Practice authorises NeuralMed to use the sub-processors below. NeuralMed imposes the same data protection obligations on them by contract and is responsible for them. Any new sub-processor is announced at least 30 days in advance; the Practice may object and, if no solution is found, may end the contract without penalty.",
          },
        },
        {
          table: {
            head: [
              { ro: "Subprocesator", en: "Sub-processor" },
              { ro: "Activitate", en: "Activity" },
              { ro: "Unde / garanții", en: "Where / safeguards" },
            ],
            rows: SUBPROCESSORS.map((s) => [{ ro: s.name, en: s.name }, s.purpose, s.location]),
          },
        },
        {
          p: {
            ro: "Transferurile în afara Spațiului Economic European au la bază clauzele contractuale standard ale Comisiei Europene sau EU-US Data Privacy Framework.",
            en: "Transfers outside the European Economic Area rely on the European Commission's standard contractual clauses or the EU-US Data Privacy Framework.",
          },
        },
      ],
    },
    {
      id: "drepturi",
      title: { ro: "7. Cererile pacienților", en: "7. Patient requests" },
      blocks: [
        {
          p: {
            ro: "Dacă un pacient se adresează direct NeuralMed, transmitem cererea Cabinetului în cel mult 72 de ore și nu răspundem în locul lui. Ajutăm Cabinetul să răspundă cererilor de acces, rectificare, ștergere, restricționare și portabilitate: portalul pacientului și exportul pe pacient sunt disponibile. Corecturile la notele clinice confirmate se fac prin completare, nu prin rescriere, iar ștergerea datelor medicale ține seama de obligația legală de păstrare a documentelor medicale.",
            en: "If a patient contacts NeuralMed directly, we forward the request to the Practice within 72 hours and do not answer on its behalf. We help the Practice answer access, rectification, erasure, restriction and portability requests: the patient portal and the per-patient export are available. Corrections to confirmed clinical notes are made as amendments, not rewrites, and erasure of health data takes into account the legal obligation to retain medical records.",
          },
        },
      ],
    },
    {
      id: "brese",
      title: { ro: "8. Încălcarea securității datelor", en: "8. Personal data breaches" },
      blocks: [
        {
          p: {
            ro: "NeuralMed anunță Cabinetul fără întârzieri nejustificate, în cel mult 48 de ore de la constatarea unei încălcări a securității datelor. Anunțul descrie ce s-a întâmplat, ce date și câte persoane sunt afectate, consecințele probabile și măsurile luate. NeuralMed ajută Cabinetul să notifice ANSPDCP în 72 de ore și, dacă e cazul, pacienții.",
            en: "NeuralMed notifies the Practice without undue delay, within 48 hours of becoming aware of a personal data breach. The notice describes what happened, which data and how many people are affected, the likely consequences and the measures taken. NeuralMed helps the Practice notify the supervisory authority (ANSPDCP) within 72 hours and, where needed, the patients.",
          },
        },
      ],
    },
    {
      id: "incetare",
      title: { ro: "9. La încetarea contractului", en: "9. When the contract ends" },
      blocks: [
        {
          p: {
            ro: "Timp de 30 de zile după încetare, Cabinetul poate cere exportul complet al datelor (documente, înregistrări, fișe, jurnale). Apoi NeuralMed șterge datele din sistemele active în cel mult 60 de zile, iar copiile de siguranță expiră în ciclul lor obișnuit. Excepție fac datele pe care legea ne obligă să le păstrăm. La cerere, confirmăm ștergerea în scris.",
            en: "For 30 days after termination, the Practice can request a full data export (documents, recordings, records, logs). NeuralMed then deletes the data from active systems within 60 days, and backups expire on their normal cycle. Data the law requires us to keep is excepted. On request, we confirm the deletion in writing.",
          },
        },
      ],
    },
    {
      id: "audit",
      title: { ro: "10. Asistență și audit", en: "10. Assistance and audit" },
      blocks: [
        {
          p: {
            ro: "NeuralMed ajută Cabinetul cu evaluarea impactului asupra protecției datelor (DPIA) și cu eventuala consultare a ANSPDCP, punând la dispoziție documentația noastră. Cabinetul poate cere informațiile necesare pentru a verifica respectarea acestui acord și poate face un audit, cu un preaviz de 30 de zile, cel mult o dată pe an, cu excepția cazului în care a avut loc o încălcare a securității datelor.",
            en: "NeuralMed helps the Practice with the data protection impact assessment (DPIA) and any consultation with ANSPDCP by providing our documentation. The Practice may request the information needed to verify compliance with this agreement and may carry out an audit, with 30 days' notice, at most once a year, unless a data breach has occurred.",
          },
        },
        {
          p: {
            ro: `În probleme de protecție a datelor, acest acord are prioritate față de Termeni. Contact: ${COMPANY.email}.`,
            en: `On data protection matters, this agreement prevails over the Terms. Contact: ${COMPANY.email}.`,
          },
        },
        { links: [{ href: "/termeni", label: { ro: "Termeni și condiții", en: "Terms and conditions" } }] },
      ],
    },
  ],
};
