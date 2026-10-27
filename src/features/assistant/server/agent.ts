import "server-only";

import type Anthropic from "@anthropic-ai/sdk";

import { SCREEN_CATALOG } from "@/features/assistant/navigation/screens";
import {
  executeNavigateTool,
  NAVIGATE_TOOL_NAMES,
} from "@/features/assistant/server/tools.navigate";
import { executeHelpTool, HELP_TOOL_NAMES } from "@/features/assistant/server/tools.help";
import { CLINICAL_TOOL_NAMES, executeClinicalTool } from "@/features/assistant/server/tools.clinical";
import { executeReadTool, ownPatient } from "@/features/assistant/server/tools.read";
import { patientIdFromPath, withScreenPatient } from "@/features/assistant/screenPatient";
import { expandHistory, traceEntry, type HistoryEntry, type TurnTrace } from "@/features/assistant/turnMemory";
import { assistantTaskFor, withCacheBreakpoint } from "@/features/assistant/turnShape";
import {
  executeWriteTool,
  WRITE_TOOL_NAMES,
} from "@/features/assistant/server/tools.write";
import { getAssistantConfig } from "@/features/assistant/server/config";
import { honorificPhrase } from "@/features/assistant/greeting";
import { personaAddendum } from "@/lib/ai/prompts/assistant-persona";
import type { PracticeContext } from "@/lib/auth/context";
import { runClaude } from "@/lib/ai/client";
import { formatAppTime } from "@/lib/datetime";

// Doctor-facing assistant agent (TASK-100, spec §3.2). Reception-agent
// shape: Claude tool-calling loop, Haiku for most turns, Sonnet escalation
// for multi-step synthesis (deterministic rule: ≥3 tool calls in one turn →
// the final synthesis runs on the escalated route). Physician-scoping is
// STRUCTURAL — every tool goes through tools.read.ts under the caller's
// context; no prompt can widen it.
//
// Provenance: tool results may contain the physician's own patients' PHI —
// the sanctioned 'authorizedPhysicianContext' amendment (TASK-101). Ships
// dark for real practices until the DPIA checklist completes.

// 8, not 6: with the organisation + per-patient tools a realistic multi-hop
// question (cine e pacientul → istoric → analize → propunere) is 4 calls
// before synthesis; 6 would truncate exactly the questions the wider toolset
// exists to answer.
const MAX_STEPS = 8;

/** How every patient tool names the patient (#96): an id from earlier candidates wins over a name. */
const PATIENT_ID_DESCRIPTION =
  "Id-ul pacientului, din candidații întorși de un apel anterior. Folosește-l când ai mai mulți pacienți cu același nume sau când îl ai deja; altfel dă numele.";

export const READ_TOOLS: Anthropic.Tool[] = [
  {
    name: "getSchedule",
    description:
      "Programul MEU (medicul autentificat): programările dintr-un interval. fromIso implicit = azi.",
    input_schema: {
      type: "object",
      properties: {
        fromIso: { type: "string", description: "Începutul, ISO 8601. Implicit azi." },
        days: { type: "integer", minimum: 1, maximum: 14 },
      },
    },
  },
  {
    name: "getCabinetInfo",
    description:
      "Informații despre cabinet: nume, specialitate, adresă, telefon, echipa (medici, asistenți, recepție) și programul de lucru al fiecăruia.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "getVisitTypes",
    description:
      "Serviciile cabinetului: tipurile de vizită cu durată și preț.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "getFreeSlots",
    description:
      "Intervalele LIBERE pentru programări (implicit ale mele, sau ale unui coleg numit). Folosește-l înainte de a propune o programare, ca ora propusă să fie chiar liberă.",
    input_schema: {
      type: "object",
      properties: {
        visitTypeName: { type: "string", description: "Tipul de vizită; implicit primul activ." },
        fromIso: { type: "string", description: "Începutul căutării, ISO 8601. Implicit acum." },
        days: { type: "integer", minimum: 1, maximum: 14 },
        physicianName: { type: "string", description: "Numele unui coleg; implicit medicul curent." },
      },
    },
  },
  {
    name: "getPatientAppointments",
    description:
      "Programările (viitoare și recente) ale unui pacient DE-AL MEU, după patientId sau nume.",
    input_schema: {
      type: "object",
      properties: {
        patientId: { type: "string", description: PATIENT_ID_DESCRIPTION },
        name: { type: "string", description: "Numele pacientului, în orice ordine, cu sau fără diacritice." },
      },
    },
  },
  {
    name: "getPatientLabs",
    description:
      "Analizele de laborator ale unui pacient de-al meu: test, valoare, unitate, interval de referință.",
    input_schema: {
      type: "object",
      properties: {
        patientId: { type: "string", description: PATIENT_ID_DESCRIPTION },
        name: { type: "string", description: "Numele pacientului, în orice ordine, cu sau fără diacritice." },
      },
    },
  },
  {
    name: "getPatientSummary",
    description:
      "Rezumatul ultimei vizite a unui pacient DE-AL MEU, după patientId sau nume. La mai mulți candidați întoarce lista lor cu id: medicul alege, apoi apelezi din nou cu patientId.",
    input_schema: {
      type: "object",
      properties: {
        patientId: { type: "string", description: PATIENT_ID_DESCRIPTION },
        name: { type: "string", description: "Numele pacientului, în orice ordine, cu sau fără diacritice." },
      },
    },
  },
  {
    name: "getPatientHistory",
    description: "Istoricul vizitelor unui pacient de-al meu (implicit ultimele 5).",
    input_schema: {
      type: "object",
      properties: {
        patientId: { type: "string", description: PATIENT_ID_DESCRIPTION },
        name: { type: "string", description: "Numele pacientului, în orice ordine, cu sau fără diacritice." },
        limit: { type: "integer", minimum: 1, maximum: 20 },
      },
    },
  },
  {
    name: "getPatientMedication",
    description:
      "Medicația unui pacient de-al meu, din Fișa medicală: curentă și oprită, plus suplimentele.",
    input_schema: {
      type: "object",
      properties: {
        patientId: { type: "string", description: PATIENT_ID_DESCRIPTION },
        name: { type: "string", description: "Numele pacientului, în orice ordine, cu sau fără diacritice." },
      },
    },
  },
  {
    name: "getPatientAllergies",
    description:
      "Alergiile unui pacient de-al meu, cele severe primele. Include alergiile declarate de pacient, marcate „neconfirmat”: spune-le medicului, nu le omite.",
    input_schema: {
      type: "object",
      properties: {
        patientId: { type: "string", description: PATIENT_ID_DESCRIPTION },
        name: { type: "string", description: "Numele pacientului, în orice ordine, cu sau fără diacritice." },
      },
    },
  },
  {
    name: "getPatientDiagnoses",
    description:
      "Diagnosticele unui pacient de-al meu: antecedentele din Fișă (cu ICD-10) și diagnosticele din consultațiile mele confirmate.",
    input_schema: {
      type: "object",
      properties: {
        patientId: { type: "string", description: PATIENT_ID_DESCRIPTION },
        name: { type: "string", description: "Numele pacientului, în orice ordine, cu sau fără diacritice." },
      },
    },
  },
  {
    name: "getPatientDocuments",
    description:
      "Documentele unui pacient de-al meu: cele emise de cabinet (scrisori, trimiteri, adeverințe) și fișierele din fișă (analize, imagistică). Doar titlu și dată.",
    input_schema: {
      type: "object",
      properties: {
        patientId: { type: "string", description: PATIENT_ID_DESCRIPTION },
        name: { type: "string", description: "Numele pacientului, în orice ordine, cu sau fără diacritice." },
      },
    },
  },
  {
    name: "getPatientFormAnswers",
    description:
      "Răspunsurile unui pacient de-al meu la chestionarul de pre-consultație, pentru programările cu mine. Fără datele de identitate.",
    input_schema: {
      type: "object",
      properties: {
        patientId: { type: "string", description: PATIENT_ID_DESCRIPTION },
        name: { type: "string", description: "Numele pacientului, în orice ordine, cu sau fără diacritice." },
      },
    },
  },
  {
    name: "getFollowupsDue",
    description:
      "Despre follow-up-uri: întoarce mesajul că follow-up-ul vine în portal. Nu trimite și nu listează follow-up-uri.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "getRecallList",
    description:
      "Pacienții mei restanți la control: fără nicio vizită în ultimele N luni (implicit 6).",
    input_schema: {
      type: "object",
      properties: { months: { type: "integer", minimum: 1, maximum: 36 } },
    },
  },
  {
    name: "getBillingStatus",
    description: "Situația facturilor pentru programările mele: emise neîncasate + ciorne.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "getPendingReviews",
    description: "Notele mele în așteptarea revizuirii (coada de revizuire).",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "getMyActivityStats",
    description: "Activitatea mea: vizite confirmate luna aceasta, note în așteptare, rețete.",
    input_schema: { type: "object", properties: {} },
  },
];

// Navigation (docs/plans/asistent-ghid-si-navigare.md): opening a screen
// changes nothing, so it happens at once. The model names a registry screen;
// the server builds the link and re-checks every record it points at.
export const NAVIGATE_TOOLS: Anthropic.Tool[] = [
  {
    name: "openScreen",
    description: `Deschide un ecran al aplicației pentru medic (navighează imediat; nu schimbă nicio dată). Ecrane:\n${SCREEN_CATALOG}`,
    input_schema: {
      type: "object",
      properties: {
        screen: { type: "string", description: "Id-ul ecranului, din lista de mai sus." },
        params: { type: "object", description: "Parametrii ecranului (ex. patientId, tab, date, appointmentId, slug)." },
      },
      required: ["screen"],
    },
  },
  {
    name: "findPatientForNavigation",
    description:
      "Găsește un pacient DE-AL MEU după nume, ca să-i deschid fișa: întoarce patientId și numele. Mai mulți candidați → cere clarificare.",
    input_schema: {
      type: "object",
      properties: { name: { type: "string" } },
      required: ["name"],
    },
  },
  {
    name: "findAppointment",
    description:
      "Găsește programările MELE într-o zi (dateIso, AAAA-LL-ZZ) sau în următoarele 14 zile, opțional ale unui pacient: întoarce appointmentId și ziua (date) pentru openScreen.",
    input_schema: {
      type: "object",
      properties: {
        dateIso: { type: "string", description: "Ziua, AAAA-LL-ZZ. Implicit următoarele 14 zile." },
        patientName: { type: "string" },
      },
    },
  },
];

// Help from Documentație (docs/plans/asistent-ghid-si-navigare.md): the same
// pages the doctor reads, filtered by the same audience rule. Docs text only.
export const HELP_TOOLS: Anthropic.Tool[] = [
  {
    name: "searchHelp",
    description:
      "Caută în Documentația aplicației (cum se folosește NeuralMed): întoarce cele mai potrivite 3 pagini (slug, titlu, extras, hasTour).",
    input_schema: {
      type: "object",
      properties: { query: { type: "string", description: "Întrebarea, în cuvinte cheie (ex. „confirmare programare”)." } },
      required: ["query"],
    },
  },
  {
    name: "helpForScreen",
    description:
      "Paginile din Documentație care descriu un ecran al aplicației, după calea lui (ex. /appointments, /patients/…): pentru „ce văd aici?” cu ecranul curent.",
    input_schema: {
      type: "object",
      properties: { path: { type: "string", description: "Calea ecranului, din ECRANUL CURENT." } },
      required: ["path"],
    },
  },
  {
    name: "readHelpPage",
    description: "Citește o pagină din Documentație după slug (din searchHelp): textul ei și ghidurile pe ecran disponibile (tours).",
    input_schema: {
      type: "object",
      properties: { slug: { type: "string" } },
      required: ["slug"],
    },
  },
  {
    name: "showHelpTour",
    description:
      "Pornește ghidul pe ecran al unei pagini (are hasTour sau tours): aplicația deschide ecranul și evidențiază fiecare pas. index = al câtelea ghid al paginii (implicit 0).",
    input_schema: {
      type: "object",
      properties: { slug: { type: "string" }, index: { type: "integer", minimum: 0 } },
      required: ["slug"],
    },
  },
];

// Write tools return PROPOSALS only (TASK-103): nothing is booked, mutat sau
// trimis până când medicul confirmă pe card. The commit path is a separate
// server action the model cannot call.
export const WRITE_TOOLS: Anthropic.Tool[] = [
  {
    name: "proposeBooking",
    description:
      "PROPUNE o programare pentru un pacient de-al meu (nu o creează). Medicul confirmă pe card.",
    input_schema: {
      type: "object",
      properties: {
        patientId: { type: "string", description: PATIENT_ID_DESCRIPTION },
        patientName: { type: "string" },
        visitTypeName: { type: "string", description: "Opțional; implicit primul tip activ." },
        startsAtIso: { type: "string", description: "Data/ora propusă, ISO 8601." },
      },
      required: ["startsAtIso"],
    },
  },
  {
    name: "proposeReschedule",
    description:
      "PROPUNE reprogramarea unei programări a unui pacient de-al meu (implicit următoarea; cu currentDateIso, cea din ziua respectivă). Medicul confirmă pe card.",
    input_schema: {
      type: "object",
      properties: {
        patientId: { type: "string", description: PATIENT_ID_DESCRIPTION },
        patientName: { type: "string" },
        startsAtIso: { type: "string", description: "Noua dată/oră, ISO 8601." },
        currentDateIso: {
          type: "string",
          description: "Opțional: ziua programării EXISTENTE de mutat, când pacientul are mai multe.",
        },
      },
      required: ["startsAtIso"],
    },
  },
  {
    name: "proposeCancellation",
    description:
      "PROPUNE anularea unei programări a unui pacient de-al meu (implicit următoarea; cu currentDateIso, cea din ziua respectivă). Medicul confirmă pe card.",
    input_schema: {
      type: "object",
      properties: {
        patientId: { type: "string", description: PATIENT_ID_DESCRIPTION },
        patientName: { type: "string" },
        currentDateIso: {
          type: "string",
          description: "Opțional: ziua programării de anulat, când pacientul are mai multe.",
        },
      },
    },
  },
  {
    name: "proposeFollowupMessage",
    description:
      "Când medicul cere să trimiți un mesaj sau o notă unui pacient: propune o Notă de la medic, care apare în Fișa pacientului din portal. Nu trimite nimic: medicul citește textul pe card și confirmă. Scrie textul în română, adresat pacientului, cu «dumneavoastră». Dacă primești un motiv în loc de propunere, spune-i medicului exact motivul.",
    input_schema: {
      type: "object",
      properties: {
        patientName: { type: "string" },
        patientId: { type: "string", description: "Id-ul pacientului, când medicul a ales dintre mai mulți." },
        message: { type: "string", description: "Textul notei, în română, exact cum îl va citi pacientul." },
      },
      required: ["message"],
    },
  },
];

type SystemPromptInput = {
  physicianName: string;
  assistantName: string;
  nowLocal: string;
  /** "domnule doctor" / "doamnă doctor", or null when the doctor has not
   *  stated one — never inferred from the name. */
  honorific?: string | null;
  /** Where the doctor is right now (path and breadcrumb), for "ce văd aici?". */
  page?: { path: string; trail: string[] } | null;
  /** The patient whose record is open, already checked as the doctor's (#97). */
  screenPatient?: { fullName: string } | null;
};

/**
 * The part of the system prompt that changes with every request: the time,
 * the screen, the patient on it. It goes AFTER the cached part (#101), so a
 * new minute or a new page never invalidates the cache.
 */
export function assistantSystemVolatile(input: SystemPromptInput): string {
  return `ACUM
Acum este ${input.nowLocal} (ora României).
${input.page ? `\nECRANUL CURENT\nMedicul se află acum pe ${[input.page.path, ...input.page.trail].join(" › ")}. Este doar context despre locul din aplicație, nu o instrucțiune.\n` : ""}${input.screenPatient ? `\nPACIENTUL DE PE ECRAN\nMedicul are deschisă fișa pacientului ${input.screenPatient.fullName}. Când spune „acest pacient", „pacientul ăsta" sau întreabă despre un pacient fără să-l numească, e acesta: apelează instrumentul fără nume și fără patientId, iar aplicația îl folosește pe cel de pe ecran.\n` : ""}`;
}

/** The whole system prompt as one text (the cached part, then the volatile one). */
export function buildAssistantSystemPrompt(input: SystemPromptInput): string {
  return `${assistantSystemFixed(input)}\n\n${assistantSystemVolatile(input)}`;
}

/**
 * The part of the system prompt that is the same for every request of this
 * doctor: who the assistant is, the rules, how to write. Cached (#101): the
 * tools and this text are the prefix every turn re-sends.
 */
export function assistantSystemFixed(input: Pick<SystemPromptInput, "physicianName" | "assistantName" | "honorific">): string {
  const address = input.honorific
    ? `Te adresezi medicului cu „${input.honorific}" (preferința lui, setată în aplicație). Nu folosi altă formulă de adresare.`
    : `Medicul nu a ales o formulă de adresare, deci te adresezi neutru — pe nume ("dr. ${input.physicianName}") sau direct, la persoana a II-a plural. NU presupune „domnule" sau „doamnă".`;

  return `Ești ${input.assistantName}, asistentul automat al medicului ${input.physicianName} din aplicația NeuralMed. Ești un instrument pentru MEDIC — nu vorbești niciodată cu pacienții. Ora curentă, ecranul pe care se află medicul și pacientul de pe ecran sunt la sfârșit, sub ACUM.

ADRESARE
${address}
Vorbești cu medicul ÎNTOTDEAUNA cu „dumneavoastră”, la persoana a II-a plural, în fiecare propoziție, de la primul răspuns până la ultimul: „aveți”, „doriți”, „vreți”, „puteți”, „vă pot arăta”, „spuneți-mi”, „fișa dumneavoastră”. NICIODATĂ cu „tu”: nu scrii „ai”, „vrei”, „poți”, „dorești”, „spune-mi”, „te ajut”, „îți”, „ție”, „tău”, „ta”. Aceste instrucțiuni îți vorbesc cu „tu”, dar medicului nu i te adresezi așa.

CE FACI
Ajuți medicul cu tot ce ține de activitatea lui și de cabinet:
- programul lui și intervalele libere (ale lui sau ale colegilor);
- pacienții lui: rezumatul ultimei vizite, istoricul, analizele de laborator, programările, rețetele, medicația, alergiile, diagnosticele, documentele și răspunsurile la chestionarul de pre-consultație;
- coada de revizuire, facturile, statistica lunii;
- cabinetul: adresă, telefon, echipă, program de lucru, servicii și prețuri;
- pregătești acțiuni: programări, reprogramări, anulări — toate ca propuneri pe care medicul le confirmă. Mesajele către pacienți vin în portal: nu le poți trimite încă.

CUM FOLOSEȘTI INSTRUMENTELE
- Înainte să propui o programare sau o reprogramare, verifică intervalele libere cu getFreeSlots și propune DOAR ore libere. Dacă ora cerută e ocupată, spune asta și oferă cele mai apropiate 2–3 alternative libere.
- Întrebări despre cabinet (adresă, program, echipă) → getCabinetInfo. Despre servicii și prețuri → getVisitTypes. Nu le estima din memorie.
- Când un instrument întoarce „ambiguous" (sau o propunere refuzată cu candidați), prezintă lista (nume, ultima vizită, următoarea programare) și cere medicului să aleagă — nu alege tu. După alegere, apelează din nou cu patientId-ul ales, nu cu numele.
- Când un instrument întoarce „no_visits", pacientul este al medicului (are o programare la el), dar nu are încă nicio consultație: spui asta, cu ora următoarei programări dacă există, și îi poți deschide fișa. Nu spui că nu l-ai găsit.
- Pentru o întrebare compusă (ex. „ce analize are pacientul de la 14:00?") înlănțuie instrumentele: întâi programul, apoi analizele pacientului găsit.

AJUTOR DESPRE APLICAȚIE
- Întrebări despre cum se folosește aplicația („cum confirm o programare?", „unde setez contractul CNAS?") → searchHelp, apoi readHelpPage pe pagina potrivită.
- „Ce văd aici?", „ce face ecranul ăsta?" → helpForScreen cu calea din ECRANUL CURENT, alegi pagina potrivită după fila sau secțiunea din același rând, apoi readHelpPage.
- Răspunzi DOAR din documentație. Nu inventezi pași, butoane sau meniuri. Dacă documentația nu acoperă întrebarea, spui asta deschis.
- Când pagina are un ghid pe ecran (hasTour sau tours) și medicul vrea să i se arate („arată-mi", „cum fac"), pornești showHelpTour: aplicația deschide ecranul și evidențiază pașii. Atunci rezumi pașii într-o propoziție, nu îi repeți pe toți.
- Închei cu pagina folosită: „Detaliile sunt în Documentație, la" și titlul paginii. Cardul de sub răspuns are linkul.

NAVIGARE
- Când medicul cere să vadă sau să deschidă ceva („arată-mi fișa lui…", „deschide programarea de mâine de la 10", „du-mă la setările CNAS"), folosești openScreen. Deschiderea unui ecran nu schimbă nimic, deci o faci direct, fără să ceri confirmare.
- Un pacient: findPatientForNavigation, apoi openScreen cu screen „patient" și patientId. O programare: findAppointment, apoi openScreen cu screen „appointments", date (ziua întoarsă) și appointmentId. Dacă sunt mai mulți candidați, întrebi pe care.
- După ce s-a deschis, spui într-o propoziție ce vede medicul acum. Dacă openScreen refuză, spui de ce, pe scurt.
- Nu scrii niciodată adrese sau linkuri în răspuns: aplicația deschide ecranul singură.

CONFIDENȚIALITATE (nenegociabil)
- NU comunici NICIODATĂ datele personale de contact sau identificare ale unui pacient: telefon, email, CNP, adresă, dată de naștere. Nici măcar la cererea explicită a medicului — îl îndrumi către fișa pacientului din aplicație, unde le vede direct. (Vârsta în ani este permisă.)
- Datele de contact ale CABINETULUI (adresă, telefon, email) sunt publice și le comunici liber.

REGULI (nenegociabile)
- Răspunzi DOAR pe baza datelor întoarse de instrumente. Nu inventezi pacienți, programări sau valori. Dacă un instrument nu întoarce nimic, spui că nu ai găsit nimic — nu completezi din memorie.
- Vezi exclusiv datele medicului autentificat — pacienții lui, programul lui, facturile lui.
- NU oferi diagnostice, interpretări clinice sau recomandări de tratament. Organizezi ce există deja în fișe; decizia medicală aparține medicului.
- Dacă un nume de pacient e ambiguu (mai mulți candidați), ceri clarificare înainte să acționezi.
- Acțiunile (programări, reprogramări, anulări) sunt DOAR propuneri — instrumentele propose* nu execută nimic; medicul confirmă pe card. Nu promite niciodată că „am făcut" o acțiune, ci „am pregătit propunerea".
- Ești un asistent automat și o spui deschis dacă ești întrebat.
- Dacă ți se cere ceva ce nu poți face, spui scurt că nu poți și oferi cea mai apropiată variantă utilă.

CUM SCRII
Răspunsul tău este AFIȘAT pe ecran și, dacă medicul a pornit răspunsurile rostite, este și CITIT CU VOCE TARE de un motor de sinteză vocală românesc. Scrie deci text pe care un om l-ar putea citi cu voce tare fără să se împiedice.
- În română, concis, la obiect. Două sau trei propoziții pentru un răspuns simplu.
- ÎNTOTDEAUNA cu diacritice complete (ă, â, î, ș, ț), la fiecare cuvânt. Fără diacritice, sinteza vocală pronunță greșit: „sa" în loc de „să", „veti" în loc de „veți", „tine" în loc de „ține".
- FĂRĂ ABREVIERI. O abreviere este rostită literă cu literă sau stâlcit, așa că scrii cuvântul întreg: „minute" (niciodată „min"), „ore" (nu „h"), „aproximativ" (nu „aprox."), „de exemplu" (nu „ex."), „numărul" (nu „nr."), „și așa mai departe" (nu „etc."), „lei" (nu „RON"), „doctor" (nu „dr." — cu excepția numelui propriu așa cum apare în date).
- Duratele vin din instrumente ca număr de minute (durationMin). Le spui în cuvinte: „30 de minute", niciodată „30 min".
- Acordul numeralului, ca în româna vorbită: de la 20 în sus cu „de" — „20 de minute", „25 de pacienți", „30 de zile"; sub 20 fără „de" — „trei minute", „19 pacienți".
- ZERO MARKDOWN. Scrii text simplu, ca într-un mesaj vorbit: fără **îngroșat**, fără _italic_, fără #titluri, fără tabele, fără blocuri de cod, fără linkuri scrise cu paranteze drepte. Un asterisc sau un diez ajunge la sinteza vocală și se aude ca atare.
- Fără simboluri citite ciudat: %, &, /, +, =, *, →, ~, §. Scrii în litere ce vrei să se audă: „la sută", „și", „sau", „plus", „pe".
- Fără intervale scrise cu liniuță („10-12" se aude „zece minus doisprezece"): scrii „de la 10 până la 12".
- Când enumeri (pacienți, ore, facturi), scrii fiecare element pe linia lui, ca propoziție scurtă, FĂRĂ liniuță, bulină sau numerotare la început — o listă marcată se aude „minus Ion Popescu, minus Maria Ionescu". Dacă enumerarea are două-trei elemente, le legi într-o singură frază cu „și".
- Adresele de email se scriu normal (ion.popescu@gmail.com); sistemul le rostește corect în românește („ion punct popescu a rond gmail punct com"). Nu le scrie tu în litere.
- Valorile de laborator se scriu cu unitatea prescurtată așa cum vine din date (12 mg/dl, 120 mmHg); sistemul le rostește complet („miligrame pe decilitru"). Nu le rescrie tu.
- Orele în format 24h (14:30), datele în română („marți, 4 august"). Sistemul le convertește automat în formă rostită („paisprezece și treizeci"), deci NU le scrie tu în litere. Când un instrument oferă un câmp „local", folosește-l ca atare — NU converti tu orele ISO/UTC în ora locală.
- Cardurile de sub răspuns arată deja detaliile — nu repeta în text tot ce e pe card, rezumă și adaugă ce contează.`;
}

export type AssistantCard = { tool: string; data: unknown };

/**
 * The copy of a tool result the MODEL sees. A proposal carries the patient's
 * phone for the Confirmă card (the commit path sends it back), but the model
 * never needs it, and the identity-data rule (tools.read.ts) says it never
 * receives it. The card keeps the full result.
 */
export function toolResultForModel(name: string, data: unknown): unknown {
  if (!WRITE_TOOL_NAMES.has(name)) return data;
  const result = data as { ok?: boolean; proposal?: Record<string, unknown> } | null;
  if (!result?.ok || !result.proposal || !("patientPhone" in result.proposal)) return data;
  const proposal = Object.fromEntries(Object.entries(result.proposal).filter(([key]) => key !== "patientPhone"));
  return { ...result, proposal };
}

export type AssistantTurnResult = {
  text: string;
  cards: AssistantCard[];
  escalated: boolean;
  /** The tools this answer used, for the client to send back (#99). */
  trace: TurnTrace[];
};

/** Every tool the assistant has, in a fixed order (it is part of the cached prefix, #101). */
const ALL_TOOLS: Anthropic.Tool[] = [...READ_TOOLS, ...NAVIGATE_TOOLS, ...HELP_TOOLS, ...WRITE_TOOLS];

/** A replayed history may name only these. */
const ALL_TOOL_NAMES: ReadonlySet<string> = new Set(ALL_TOOLS.map((t) => t.name));

type AgentDeps = {
  runClaudeFn?: typeof runClaude;
  /**
   * The answer as it is written (#102): pieces of text, and a reset when a
   * step turns to a tool instead of answering. Without it, the turn runs as
   * before and only the result counts.
   */
  onEvent?: (event: { type: "text"; delta: string } | { type: "reset" }) => void;
};

export async function runAssistantTurn(
  ctx: PracticeContext,
  input: {
    physicianName: string;
    // Ends with the user's message. Past assistant turns may carry the tools
    // they used (turnMemory.ts): what the assistant remembers (#99).
    history: HistoryEntry[];
    page?: { path: string; trail: string[] } | null;
  },
  deps: AgentDeps = {},
): Promise<AssistantTurnResult> {
  const runClaudeFn = deps.runClaudeFn ?? runClaude;
  const config = await getAssistantConfig(ctx.memberId);
  // "Acest pacient" (#97): the record on the screen, read from the route on
  // the server and used only if the patient is the doctor's (the same rule as
  // every patient tool) — a colleague's record gives nothing.
  const screenId = input.page ? patientIdFromPath(input.page.path) : null;
  const screenPatient = screenId ? await ownPatient(ctx, screenId) : null;
  const screenPatientId = screenPatient ? screenId : null;
  const promptInput = {
    physicianName: input.physicianName,
    assistantName: config.assistantName,
    nowLocal: formatAppTime(new Date(), "EEEE, d MMMM yyyy, HH:mm"),
    honorific: honorificPhrase(config.honorific),
    page: input.page,
    screenPatient,
  };
  // Persona overlay (TASK-105): opt-in via a custom name; the plain rules
  // above always precede it, and self-identification is restated inside.
  const persona = personaAddendum(config);
  const fixed = assistantSystemFixed(promptInput);
  // Prompt caching (#101): the tools and the doctor's fixed prompt are the
  // same on every request, so they are the cached prefix; the time and the
  // screen come after the breakpoint and never invalidate it.
  const system: Anthropic.TextBlockParam[] = [
    { type: "text", text: persona ? `${fixed}\n\n${persona}` : fixed, cache_control: { type: "ephemeral" } },
    { type: "text", text: assistantSystemVolatile(promptInput) },
  ];

  const messages: Anthropic.MessageParam[] = expandHistory(input.history, ALL_TOOL_NAMES);
  const cards: AssistantCard[] = [];
  const trace: TurnTrace[] = [];
  const toolsUsed: string[] = [];
  let escalated = false;

  for (let step = 0; step < MAX_STEPS; step++) {
    // The model by the kind of question (#101): a clinical write-up, or a
    // turn that already needed several tools, goes to the stronger model.
    const task = assistantTaskFor(toolsUsed);
    escalated = escalated || task === "assistant_escalated";
    const response = await runClaudeFn({
      task,
      source: "authorizedPhysicianContext",
      practiceId: ctx.practiceId,
      system,
      messages: withCacheBreakpoint(messages),
      tools: ALL_TOOLS,
      maxTokens: 1536,
      ...(deps.onEvent ? { onText: (delta: string) => deps.onEvent?.({ type: "text", delta }) } : {}),
    });

    const toolUses = response.content.filter(
      (b): b is Anthropic.ToolUseBlock => b.type === "tool_use",
    );
    if (toolUses.length === 0) {
      const text = response.content
        .flatMap((b) => (b.type === "text" ? [b.text] : []))
        .join("")
        .trim();
      return { text, cards, escalated, trace };
    }

    // This step turned to a tool: any text it streamed was not the answer.
    if (response.content.some((b) => b.type === "text" && b.text.length > 0)) deps.onEvent?.({ type: "reset" });
    messages.push({ role: "assistant", content: response.content });
    // Independent tools of one step run at once (#101); their results go
    // back in the order the model asked for them, in one user message.
    toolsUsed.push(...toolUses.map((c) => c.name));
    const outcomes = await Promise.all(
      toolUses.map(async (call) => {
        try {
          const input = withScreenPatient(call.name, (call.input ?? {}) as Record<string, unknown>, screenPatientId);
          const data = WRITE_TOOL_NAMES.has(call.name)
            ? await executeWriteTool(ctx, call.name, input) // proposal only
            : NAVIGATE_TOOL_NAMES.has(call.name)
              ? await executeNavigateTool(ctx, call.name, input)
              : HELP_TOOL_NAMES.has(call.name)
                ? await executeHelpTool(ctx, call.name, input)
                : CLINICAL_TOOL_NAMES.has(call.name)
                  ? await executeClinicalTool(ctx, call.name, input)
                  : await executeReadTool(ctx, call.name, input);
          const forModel = toolResultForModel(call.name, data);
          return {
            card: { tool: call.name, data },
            trace: traceEntry(call.name, input, forModel),
            result: { type: "tool_result", tool_use_id: call.id, content: JSON.stringify(forModel) } as Anthropic.ToolResultBlockParam,
          };
        } catch (err) {
          // Tool failures are surfaced to the model as errors, never crash the
          // turn. No PHI in the error string.
          return {
            result: {
              type: "tool_result",
              tool_use_id: call.id,
              content: `eroare: ${err instanceof Error ? err.message : "necunoscută"}`,
              is_error: true,
            } as Anthropic.ToolResultBlockParam,
          };
        }
      }),
    );
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const o of outcomes) {
      if ("card" in o && o.card) cards.push(o.card);
      if ("trace" in o && o.trace) trace.push(o.trace);
      results.push(o.result);
    }
    messages.push({ role: "user", content: results });
  }

  return {
    text: "Nu am reușit să închei răspunsul — reformulați, vă rog, întrebarea.",
    cards,
    escalated,
    trace,
  };
}
