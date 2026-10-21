import { ANSPDCP, COMPANY } from "./company";
import { STORAGE_ITEMS } from "./cookies";
import { SUBPROCESSORS } from "./subprocessors";
import type { LegalDoc } from "./types";

// Politica de confidențialitate — NeuralMed as CONTROLLER (site visitors,
// prospects, newsletter, practice staff accounts, billing). Patient data in
// the platform is the practice's (controller); NeuralMed processes it under
// the DPA (/dpa). Draft for counsel review.

export const PRIVACY: LegalDoc = {
  slug: "confidentialitate",
  chip: { ro: "Confidențialitate", en: "Privacy" },
  title: { ro: "Politica de confidențialitate", en: "Privacy policy" },
  lead: {
    ro: "Ce date personale prelucrăm, de ce, cât timp le păstrăm și ce drepturi ai. Pe scurt: colectăm puțin, nu vindem nimic și nu folosim cookie-uri de urmărire.",
    en: "What personal data we process, why, how long we keep it and what rights you have. In short: we collect little, sell nothing and use no tracking cookies.",
  },
  sections: [
    {
      id: "operator",
      title: { ro: "1. Cine suntem", en: "1. Who we are" },
      blocks: [
        {
          p: {
            ro: `Operatorul datelor descrise aici este ${COMPANY.name}, CUI ${COMPANY.cui}, ${COMPANY.regCom}, cu sediul în ${COMPANY.address} („NeuralMed”, „noi”). Ne poți scrie oricând la ${COMPANY.email} pentru orice întrebare despre datele tale.`,
            en: `The controller of the data described here is ${COMPANY.name}, VAT ID ${COMPANY.cui}, ${COMPANY.regCom}, registered at ${COMPANY.address} ("NeuralMed", "we"). You can write to us any time at ${COMPANY.email} with any question about your data.`,
          },
        },
      ],
    },
    {
      id: "pacienti",
      title: { ro: "2. Dacă ești pacientul unui cabinet", en: "2. If you are a patient of a practice" },
      blocks: [
        {
          p: {
            ro: "Datele tale medicale (programări, consultații, înregistrări, rețete, formulare) sunt ale cabinetului la care te tratezi. Cabinetul este operatorul acestor date, iar NeuralMed le prelucrează doar în numele și la instrucțiunile cabinetului, pe baza unui acord de prelucrare a datelor (DPA). Pentru acces, rectificare, ștergere sau orice altă cerere, adresează-te cabinetului. Dacă ne scrii nouă, transmitem cererea cabinetului în cel mult 72 de ore.",
            en: "Your health data (appointments, consultations, recordings, prescriptions, forms) belongs to the practice treating you. The practice is the controller of that data, and NeuralMed processes it only on the practice's behalf and instructions, under a data processing agreement (DPA). For access, rectification, erasure or any other request, contact the practice. If you write to us, we forward the request to the practice within 72 hours.",
          },
        },
        {
          p: {
            ro: "Când vorbești cu recepția automată pe WhatsApp sau la telefon, ți se spune de la început că răspunde un asistent automat. Niciun rezultat generat automat nu intră în fișa ta medicală fără verificarea și confirmarea medicului.",
            en: "When you talk to the automated reception on WhatsApp or by phone, you are told at the start that an automated assistant is answering. No automatically generated output enters your medical record without the physician reviewing and confirming it.",
          },
        },
        { links: [{ href: "/dpa", label: { ro: "Acordul de prelucrare a datelor (DPA)", en: "Data processing agreement (DPA)" } }] },
      ],
    },
    {
      id: "date",
      title: { ro: "3. Ce date prelucrăm, de ce și cât timp", en: "3. What data we process, why and for how long" },
      blocks: [
        {
          table: {
            head: [
              { ro: "Situația", en: "Situation" },
              { ro: "Date", en: "Data" },
              { ro: "Scop și temei (GDPR)", en: "Purpose and legal basis (GDPR)" },
              { ro: "Cât timp", en: "How long" },
            ],
            rows: [
              [
                { ro: "Vizitezi site-ul", en: "You visit the website" },
                { ro: "Adresa IP, browserul, paginile cerute (jurnale tehnice)", en: "IP address, browser, pages requested (technical logs)" },
                { ro: "Securitatea și funcționarea site-ului — interes legitim, art. 6(1)(f)", en: "Security and operation of the site — legitimate interest, Art. 6(1)(f)" },
                { ro: "Cel mult 30 de zile", en: "Up to 30 days" },
              ],
              [
                { ro: "Ceri un demo", en: "You request a demo" },
                { ro: "Cabinetul, persoana de contact, e-mail, telefon, oraș, adresa cabinetului, zilele preferate, mesajul tău", en: "Practice, contact person, e-mail, phone, city, practice address, preferred days, your message" },
                { ro: "Accesul la demo și programarea demonstrației — interes legitim, art. 6(1)(f)", en: "Demo access and scheduling the demonstration — legitimate interest, Art. 6(1)(f)" },
                { ro: "12 luni de la ultimul contact, dacă nu devii client", en: "12 months from last contact, unless you become a customer" },
              ],
              [
                { ro: "Te abonezi la newsletter", en: "You subscribe to the newsletter" },
                { ro: "E-mail, limba aleasă", en: "E-mail, chosen language" },
                { ro: "Trimiterea newsletterului — consimțământ, art. 6(1)(a)", en: "Sending the newsletter — consent, Art. 6(1)(a)" },
                { ro: "Până te dezabonezi (link în fiecare e-mail)", en: "Until you unsubscribe (link in every e-mail)" },
              ],
              [
                { ro: "Lucrezi într-un cabinet care folosește NeuralMed", en: "You work at a practice using NeuralMed" },
                { ro: "Nume, e-mail, telefon, rol, parafa, jurnalul de acces și de acțiuni", en: "Name, e-mail, phone, role, stamp code, access and action log" },
                { ro: "Contul tău și securitatea platformei — executarea contractului cu cabinetul, art. 6(1)(b), și interes legitim, art. 6(1)(f)", en: "Your account and platform security — performance of the contract with the practice, Art. 6(1)(b), and legitimate interest, Art. 6(1)(f)" },
                { ro: "Cât timp ai cont; jurnalele de audit cât timp le cere legea pentru fișa medicală", en: "While you have an account; audit logs as long as the law requires for the medical record" },
              ],
              [
                { ro: "Cabinetul plătește abonamentul", en: "The practice pays the subscription" },
                { ro: "Datele firmei, persoana de contact, facturile", en: "Company details, contact person, invoices" },
                { ro: "Facturare și evidență contabilă — obligație legală, art. 6(1)(c)", en: "Invoicing and accounting — legal obligation, Art. 6(1)(c)" },
                { ro: "10 ani (Legea contabilității nr. 82/1991)", en: "10 years (Romanian Accounting Law 82/1991)" },
              ],
              [
                { ro: "Te contactăm ca potențial client", en: "We contact you as a prospective customer" },
                { ro: "Date publice ale cabinetului (denumire, adresă, specialitate, telefon, e-mail de contact)", en: "Public practice details (name, address, specialty, phone, contact e-mail)" },
                { ro: "Prezentarea serviciului către cabinete — interes legitim, art. 6(1)(f). Te poți opune oricând, cu un singur răspuns", en: "Presenting the service to practices — legitimate interest, Art. 6(1)(f). You can object any time, with a single reply" },
                { ro: "Până te opui sau cel mult 12 luni fără răspuns", en: "Until you object or at most 12 months without reply" },
              ],
              [
                { ro: "Ne scrii (suport, întrebări)", en: "You write to us (support, questions)" },
                { ro: "E-mail, numele și conținutul mesajului", en: "E-mail, name and message content" },
                { ro: "Răspunsul la cererea ta — interes legitim, art. 6(1)(f)", en: "Answering your request — legitimate interest, Art. 6(1)(f)" },
                { ro: "3 ani de la ultimul mesaj", en: "3 years from the last message" },
              ],
            ],
          },
        },
        {
          p: {
            ro: "Nu vindem date, nu facem publicitate țintită și nu folosim datele pacienților pentru a antrena modele de inteligență artificială.",
            en: "We do not sell data, do not run targeted advertising and do not use patient data to train artificial intelligence models.",
          },
        },
      ],
    },
    {
      id: "destinatari",
      title: { ro: "4. Cui transmitem datele", en: "4. Who receives the data" },
      blocks: [
        {
          p: {
            ro: "Folosim furnizori atent aleși, care prelucrează datele doar la instrucțiunile noastre, pe bază de contract. Lista completă:",
            en: "We use carefully chosen providers that process data only on our instructions, under contract. The full list:",
          },
        },
        {
          table: {
            head: [
              { ro: "Furnizor", en: "Provider" },
              { ro: "Pentru ce", en: "What for" },
              { ro: "Unde / garanții", en: "Where / safeguards" },
            ],
            rows: SUBPROCESSORS.map((s) => [{ ro: s.name, en: s.name }, s.purpose, s.location]),
          },
        },
        {
          p: {
            ro: "Când un furnizor prelucrează date în afara Spațiului Economic European, transferul are la bază clauzele contractuale standard aprobate de Comisia Europeană sau EU-US Data Privacy Framework. Poți cere o copie a garanțiilor la adresa de mai sus. Transmitem date autorităților doar când legea ne obligă.",
            en: "When a provider processes data outside the European Economic Area, the transfer relies on the European Commission's standard contractual clauses or the EU-US Data Privacy Framework. You can ask for a copy of the safeguards at the address above. We disclose data to authorities only when the law requires it.",
          },
        },
      ],
    },
    {
      id: "cookies",
      title: { ro: "5. Cookie-uri și stocare locală", en: "5. Cookies and local storage" },
      blocks: [
        {
          p: {
            ro: "Nu folosim cookie-uri de analiză, de publicitate sau de la terți pentru urmărire. Folosim doar cookie-uri și stocare locală strict necesare pentru funcționare sau care țin minte o alegere făcută de tine. Acestea nu au nevoie de consimțământ (Legea nr. 506/2004, art. 4 alin. (5)), de aceea nu îți afișăm un banner de cookie-uri. Dacă vom adăuga vreodată alte cookie-uri, îți vom cere întâi acordul.",
            en: "We use no analytics, advertising or third-party tracking cookies. We only use cookies and local storage that are strictly necessary for the service or that remember a choice you made. These need no consent (Romanian Law 506/2004, Art. 4(5)), which is why we show no cookie banner. If we ever add other cookies, we will ask for your consent first.",
          },
        },
        {
          table: {
            head: [
              { ro: "Nume", en: "Name" },
              { ro: "Tip", en: "Type" },
              { ro: "Rol", en: "Purpose" },
              { ro: "Durată", en: "Lifetime" },
            ],
            rows: STORAGE_ITEMS.map((c) => [{ ro: c.name, en: c.name }, c.kind, c.purpose, c.lifetime]),
          },
        },
        {
          p: {
            ro: "Le poți șterge oricând din setările browserului. Fără cookie-ul de sesiune nu te poți autentifica.",
            en: "You can delete them any time from your browser settings. Without the session cookie you cannot sign in.",
          },
        },
      ],
    },
    {
      id: "drepturi",
      title: { ro: "6. Drepturile tale", en: "6. Your rights" },
      blocks: [
        {
          list: [
            { ro: "Acces: poți afla ce date avem despre tine și poți primi o copie.", en: "Access: you can learn what data we hold about you and get a copy." },
            { ro: "Rectificare: poți cere corectarea datelor greșite.", en: "Rectification: you can ask us to correct wrong data." },
            { ro: "Ștergere: poți cere ștergerea datelor, cu excepția celor pe care legea ne obligă să le păstrăm.", en: "Erasure: you can ask us to delete data, except data the law requires us to keep." },
            { ro: "Restricționare: poți cere să oprim temporar prelucrarea.", en: "Restriction: you can ask us to pause processing." },
            { ro: "Portabilitate: poți primi datele într-un format structurat, ca să le duci în altă parte.", en: "Portability: you can receive the data in a structured format to take elsewhere." },
            { ro: "Opoziție: te poți opune prelucrării bazate pe interes legitim, inclusiv prospectării, oricând.", en: "Objection: you can object to processing based on legitimate interest, including prospecting, at any time." },
            { ro: "Retragerea consimțământului: oricând, fără să afecteze ce s-a făcut înainte.", en: "Withdrawing consent: any time, without affecting what was done before." },
          ],
        },
        {
          p: {
            ro: `Scrie-ne la ${COMPANY.email}. Răspundem în cel mult o lună. Dacă nu ești mulțumit, poți depune o plângere la ${ANSPDCP.name}, ${ANSPDCP.address}, ${ANSPDCP.site}.`,
            en: `Write to us at ${COMPANY.email}. We answer within one month. If you are not satisfied, you can lodge a complaint with the Romanian data protection authority, ANSPDCP, ${ANSPDCP.address}, ${ANSPDCP.site}.`,
          },
        },
      ],
    },
    {
      id: "securitate",
      title: { ro: "7. Cum protejăm datele", en: "7. How we protect the data" },
      blocks: [
        {
          list: [
            { ro: "Datele stau în baze de date din Uniunea Europeană și circulă doar criptat (TLS).", en: "Data is stored in databases in the European Union and travels only encrypted (TLS)." },
            { ro: "Datele fiecărui cabinet sunt separate, iar datele medicale sunt într-o zonă separată de cele administrative, cu acces doar pentru cine are nevoie.", en: "Each practice's data is isolated, and health data sits apart from administrative data, accessible only to those who need it." },
            { ro: "Fiecare acces la date medicale este înregistrat într-un jurnal de audit care nu poate fi modificat.", en: "Every access to health data is recorded in an audit log that cannot be altered." },
            { ro: "Textele clinice trimise modelelor de limbaj sunt reduse la minimul necesar, iar datele de identificare sunt eliminate acolo unde nu sunt necesare.", en: "Clinical text sent to language models is kept to the minimum needed, and identifying details are removed where they are not needed." },
          ],
        },
      ],
    },
    {
      id: "automat",
      title: { ro: "8. Decizii automate", en: "8. Automated decisions" },
      blocks: [
        {
          p: {
            ro: "Nu luăm decizii bazate exclusiv pe prelucrare automată care să producă efecte juridice asupra ta. Funcțiile automate (transcriere, structurarea notei, recepția automată) pregătesc munca, dar decizia clinică aparține întotdeauna medicului.",
            en: "We make no decisions based solely on automated processing that produce legal effects on you. Automated features (transcription, note structuring, the automated reception) prepare the work, but the clinical decision always belongs to the physician.",
          },
        },
      ],
    },
    {
      id: "modificari",
      title: { ro: "9. Modificări", en: "9. Changes" },
      blocks: [
        {
          p: {
            ro: "Când schimbăm această politică, actualizăm data de mai sus. Dacă schimbarea este importantă, îi anunțăm pe utilizatorii cu cont prin e-mail sau în aplicație.",
            en: "When we change this policy, we update the date above. If the change is significant, we notify account holders by e-mail or in the app.",
          },
        },
      ],
    },
  ],
};
