import { COMPANY } from "./company";
import type { LegalDoc } from "./types";

// Termenii de utilizare — the contract between NeuralMed and a practice.
// The DPA (/dpa) is Annex 1 and part of these terms, so the single Clerk
// sign-up checkbox ("I accept the Terms and the Privacy policy") covers it.
// Draft for counsel review.

export const TERMS: LegalDoc = {
  slug: "termeni",
  chip: { ro: "Termeni", en: "Terms" },
  title: { ro: "Termeni și condiții", en: "Terms and conditions" },
  lead: {
    ro: "Regulile de folosire a platformei NeuralMed de către cabinete și clinici. Acordul de prelucrare a datelor (DPA) face parte din acești termeni.",
    en: "The rules for practices and clinics using the NeuralMed platform. The data processing agreement (DPA) is part of these terms.",
  },
  sections: [
    {
      id: "parti",
      title: { ro: "1. Părțile și acceptarea", en: "1. Parties and acceptance" },
      blocks: [
        {
          p: {
            ro: `Acești termeni se încheie între ${COMPANY.name}, CUI ${COMPANY.cui}, cu sediul în ${COMPANY.address} („NeuralMed”), și cabinetul sau clinica pentru care se creează contul („Cabinetul”). Prin bifarea căsuței de acceptare la crearea contului, persoana care se înscrie confirmă că are dreptul să angajeze Cabinetul și acceptă acești termeni în numele lui.`,
            en: `These terms are concluded between ${COMPANY.name}, VAT ID ${COMPANY.cui}, registered at ${COMPANY.address} ("NeuralMed"), and the practice or clinic for which the account is created (the "Practice"). By ticking the acceptance box when creating the account, the person signing up confirms they are authorised to bind the Practice and accepts these terms on its behalf.`,
          },
        },
      ],
    },
    {
      id: "serviciu",
      title: { ro: "2. Serviciul", en: "2. The service" },
      blocks: [
        {
          p: {
            ro: "NeuralMed este o platformă software pentru cabinete medicale: recepție automată pe WhatsApp și telefon, programări, formulare înainte de vizită, scrib (transcrierea și structurarea consultației), asistent, documente, facturare și rapoarte. Funcțiile disponibile depind de abonamentul ales.",
            en: "NeuralMed is a software platform for medical practices: automated reception on WhatsApp and phone, scheduling, pre-visit forms, a scribe (transcribing and structuring the consultation), an assistant, documents, invoicing and reports. The features available depend on the chosen plan.",
          },
        },
        {
          p: {
            ro: "NeuralMed este un instrument de lucru, nu un medic. Ce generează automat platforma este o propunere: nimic nu intră în fișa pacientului fără verificarea și confirmarea medicului. Decizia clinică și răspunderea pentru ea aparțin întotdeauna medicului.",
            en: "NeuralMed is a work tool, not a physician. What the platform generates automatically is a proposal: nothing enters the patient record without the physician reviewing and confirming it. The clinical decision, and responsibility for it, always belong to the physician.",
          },
        },
      ],
    },
    {
      id: "cont",
      title: { ro: "3. Contul și accesul", en: "3. Account and access" },
      blocks: [
        {
          list: [
            { ro: "Cabinetul decide cine primește acces și ce rol are fiecare membru.", en: "The Practice decides who gets access and what role each member has." },
            { ro: "Fiecare utilizator are propriul cont. Conturile nu se împrumută.", en: "Each user has their own account. Accounts are not shared." },
            { ro: "Cabinetul ne anunță imediat dacă suspectează un acces neautorizat.", en: "The Practice tells us immediately if it suspects unauthorised access." },
            { ro: "Cabinetul retrage accesul membrilor care pleacă.", en: "The Practice removes access for members who leave." },
          ],
        },
      ],
    },
    {
      id: "plata",
      title: { ro: "4. Abonament și plată", en: "4. Subscription and payment" },
      blocks: [
        {
          p: {
            ro: "Prețurile sunt cele afișate pe pagina de prețuri la data comenzii. Abonamentul se plătește în avans, lunar sau anual, prin Stripe, și se reînnoiește automat până la anulare. Anularea are efect la sfârșitul perioadei plătite. Modificările de preț se anunță cu cel puțin 30 de zile înainte.",
            en: "Prices are those shown on the pricing page at the time of order. The subscription is paid in advance, monthly or yearly, through Stripe, and renews automatically until cancelled. Cancellation takes effect at the end of the paid period. Price changes are announced at least 30 days in advance.",
          },
        },
        { links: [{ href: "/pricing", label: { ro: "Prețuri", en: "Pricing" } }] },
      ],
    },
    {
      id: "obligatii",
      title: { ro: "5. Obligațiile Cabinetului", en: "5. The Practice's obligations" },
      blocks: [
        {
          list: [
            { ro: "Să aibă temei legal pentru datele pacienților pe care le introduce și să își informeze pacienții despre prelucrare (inclusiv despre folosirea NeuralMed).", en: "To have a legal basis for the patient data it enters and to inform its patients about the processing (including the use of NeuralMed)." },
            { ro: "Să obțină consimțământul pacienților acolo unde legea îl cere (de exemplu, pentru înregistrarea consultației), folosind formularele din platformă sau proprii.", en: "To obtain patient consent where the law requires it (for example, for recording the consultation), using the platform's forms or its own." },
            { ro: "Să verifice tot ce generează automat platforma înainte de confirmare.", en: "To review everything the platform generates automatically before confirming it." },
            { ro: "Să respecte obligațiile de păstrare a documentelor medicale (Legea nr. 95/2006 și normele aplicabile).", en: "To meet the medical-record retention obligations (Law 95/2006 and applicable rules)." },
            { ro: "Să nu folosească platforma în scopuri ilegale, să nu încerce să o ocolească sau să o suprasolicite și să nu acceseze datele altor cabinete.", en: "Not to use the platform unlawfully, not to try to circumvent or overload it, and not to access other practices' data." },
          ],
        },
      ],
    },
    {
      id: "date",
      title: { ro: "6. Protecția datelor", en: "6. Data protection" },
      blocks: [
        {
          p: {
            ro: "Pentru datele pacienților și ale personalului introduse în platformă, Cabinetul este operator, iar NeuralMed este persoană împuternicită (art. 28 GDPR). Acordul de prelucrare a datelor (DPA) este Anexa 1 la acești termeni și face parte din ei. Pentru datele pe care le prelucrăm ca operator (de exemplu, facturarea), se aplică Politica de confidențialitate.",
            en: "For the patient and staff data entered into the platform, the Practice is the controller and NeuralMed is the processor (GDPR Art. 28). The data processing agreement (DPA) is Annex 1 to these terms and part of them. For data we process as controller (for example, billing), the Privacy policy applies.",
          },
        },
        {
          links: [
            { href: "/dpa", label: { ro: "Anexa 1 — Acordul de prelucrare a datelor", en: "Annex 1 — Data processing agreement" } },
            { href: "/confidentialitate", label: { ro: "Politica de confidențialitate", en: "Privacy policy" } },
          ],
        },
      ],
    },
    {
      id: "proprietate",
      title: { ro: "7. Proprietate", en: "7. Ownership" },
      blocks: [
        {
          p: {
            ro: "Datele Cabinetului rămân ale Cabinetului. NeuralMed păstrează drepturile asupra platformei, a codului și a șabloanelor proprii și acordă Cabinetului un drept de folosire neexclusiv, pe durata abonamentului. NeuralMed nu folosește datele Cabinetului pentru a antrena modele de inteligență artificială.",
            en: "The Practice's data remains the Practice's. NeuralMed keeps the rights to the platform, its code and its own templates, and grants the Practice a non-exclusive right of use for the duration of the subscription. NeuralMed does not use the Practice's data to train artificial intelligence models.",
          },
        },
      ],
    },
    {
      id: "disponibilitate",
      title: { ro: "8. Disponibilitate și suport", en: "8. Availability and support" },
      blocks: [
        {
          p: {
            ro: `Depunem toate eforturile rezonabile ca platforma să fie disponibilă permanent. Lucrările planificate se anunță din timp. Suportul se oferă la ${COMPANY.email}, în zilele lucrătoare.`,
            en: `We make every reasonable effort to keep the platform available at all times. Planned maintenance is announced in advance. Support is provided at ${COMPANY.email} on working days.`,
          },
        },
      ],
    },
    {
      id: "raspundere",
      title: { ro: "9. Răspundere", en: "9. Liability" },
      blocks: [
        {
          p: {
            ro: "În limitele permise de lege, răspunderea totală a NeuralMed față de Cabinet este limitată la sumele plătite de Cabinet în ultimele 12 luni. NeuralMed nu răspunde pentru prejudicii indirecte și nici pentru deciziile clinice luate pe baza conținutului din platformă. Limitarea nu se aplică în caz de intenție sau culpă gravă.",
            en: "To the extent permitted by law, NeuralMed's total liability to the Practice is limited to the amounts paid by the Practice in the last 12 months. NeuralMed is not liable for indirect damages or for clinical decisions taken based on content in the platform. The limitation does not apply in case of intent or gross negligence.",
          },
        },
      ],
    },
    {
      id: "incetare",
      title: { ro: "10. Durată și încetare", en: "10. Term and termination" },
      blocks: [
        {
          p: {
            ro: "Contractul durează cât timp abonamentul este activ. Oricare parte îl poate înceta cu efect la sfârșitul perioadei plătite. NeuralMed poate suspenda accesul dacă plata întârzie peste 30 de zile sau dacă platforma este folosită cu încălcarea acestor termeni.",
            en: "The contract lasts as long as the subscription is active. Either party may end it with effect at the end of the paid period. NeuralMed may suspend access if payment is more than 30 days late or if the platform is used in breach of these terms.",
          },
        },
        {
          p: {
            ro: "La încetare, Cabinetul poate cere exportul complet al datelor timp de 30 de zile. După aceea, datele se șterg conform DPA, cu excepția celor pe care legea ne obligă să le păstrăm.",
            en: "On termination, the Practice can request a full data export for 30 days. After that, the data is deleted as set out in the DPA, except data the law requires us to keep.",
          },
        },
      ],
    },
    {
      id: "modificari",
      title: { ro: "11. Modificări și legea aplicabilă", en: "11. Changes and governing law" },
      blocks: [
        {
          p: {
            ro: "Modificările importante ale termenilor se anunță cu cel puțin 30 de zile înainte, prin e-mail sau în aplicație. Contractul este guvernat de legea română. Litigiile se soluționează pe cale amiabilă sau, dacă nu se poate, de instanțele competente de la sediul NeuralMed.",
            en: "Significant changes to these terms are announced at least 30 days in advance, by e-mail or in the app. The contract is governed by Romanian law. Disputes are settled amicably or, failing that, by the competent courts at NeuralMed's registered office.",
          },
        },
      ],
    },
  ],
};
