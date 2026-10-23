import type { Prng } from "@/lib/demo/blueprint/prng";
import type { CnasClass, DemoAt, DemoPhysicianKey } from "@/lib/demo/blueprint/types";

// Everything in the demo cabinet that is not a patient record: the two
// draft_ready consultations, WhatsApp threads, tasks, patient-proposed
// updates, pre-visit form answers, and the calendar-only "agenda" patients.

// ---------------------------------------------------------------------------
// draft_ready visits (one per physician): the review screen
// ---------------------------------------------------------------------------

export type DraftField = { value: unknown; confidence: number; evidence: string | null };

export type DraftVisit = {
  physician: DemoPhysicianKey;
  patientKey: string;
  /** Appointment ref on the previous working day (calendar.ts). */
  appointmentRef: string;
  transcript: string;
  /** Extraction output keyed by the template's field keys. */
  fields: Record<string, DraftField>;
};

const f = (value: unknown, confidence: number, evidence: string | null): DraftField => ({ value, confidence, evidence });

const OWNER_TRANSCRIPT = `MEDIC: Bună ziua, domnule Bălan. Doamna doctor Marin mi-a scris că aveți o apăsare în piept la efort. Povestiți-mi.
PACIENT: Bună ziua. De vreo patru săptămâni, când urc la mine la etajul trei, simt o apăsare aici, în mijlocul pieptului. Mă opresc două-trei minute și trece.
MEDIC: Ați folosit spray-ul cu nitroglicerină?
PACIENT: Nu, încă nu, mi-a fost frică să nu-mi scadă tensiunea.
MEDIC: Durere în repaus, noaptea, ați avut?
PACIENT: Nu, niciodată în repaus.
MEDIC: Tensiunea acum este 146 cu 88, pulsul 74, ritmic. Inima se aude bine, fără sufluri. EKG-ul de azi arată ritm sinusal, cu undele T aplatizate în V5, V6, ca la doamna doctor.
MEDIC: Fratele dumneavoastră a făcut infarct la 54 de ani, ați fumat 25 de ani, colesterolul rău e 148. Suspicionez angină pectorală de efort. Facem un test de efort săptămâna aceasta.
MEDIC: Continuați Aspenter 75 o dată pe zi. Începem atorvastatină 40 de miligrame seara și Concor 2,5 dimineața, pentru treizeci de zile. Spray-ul îl folosiți la durere, stând jos.
PACIENT: Am înțeles. Și cu mașina, pot să lucrez?
MEDIC: Da, dar fără efort fizic mare până la test. Dacă durerea apare în repaus sau nu trece în cinci minute, sunați la 112.`;

const DOCTOR_TRANSCRIPT = `MEDIC: Bună dimineața, doamna Matei. Ați venit pentru rețetă?
PACIENT: Da, doamna doctor, s-au terminat pastilele de tensiune. Mă simt bine, acasă am avut 125, 135 cu 80.
MEDIC: Amețeli când vă ridicați din pat?
PACIENT: Nu, de când mă ridic mai încet nu mai am.
MEDIC: Tensiunea acum este 130 cu 78, pulsul 70. Inima bate ritmic, plămânii sunt curați, nu aveți edeme la picioare.
MEDIC: Continuăm Enap 10 miligrame dimineața, Tertensif 1,5 dimineața și Simvastatin 20 seara, rețeta compensată pe 90 de zile. Și vă fac azi și vaccinul antigripal.
PACIENT: Bine. Și analizele?
MEDIC: Profilul lipidic și creatinina le facem înainte de controlul de peste trei luni.`;

export const DRAFT_VISITS: Omit<DraftVisit, "appointmentRef">[] = [
  {
    physician: "owner",
    patientKey: "f06",
    transcript: OWNER_TRANSCRIPT,
    fields: {
      motivul_prezentarii: f(
        "Apăsare retrosternală la efort (urcatul a 3 etaje) de aproximativ 4 săptămâni, care cedează în 2-3 minute de repaus. Fără durere în repaus. Nu a folosit nitroglicerina.",
        0.93,
        "când urc la mine la etajul trei, simt o apăsare aici, în mijlocul pieptului",
      ),
      istoric_cardiovascular: f(
        "HTA; fost fumător 25 de ani; frate cu infarct miocardic la 54 de ani; LDL 148 mg/dL.",
        0.86,
        "Fratele dumneavoastră a făcut infarct la 54 de ani, ați fumat 25 de ani",
      ),
      factori_de_risc: f(["hta", "fumat", "dislipidemie", "istoric_familial"], 0.84, "ați fumat 25 de ani, colesterolul rău e 148"),
      tensiune_sistolica: f("146", 0.97, "Tensiunea acum este 146 cu 88"),
      tensiune_diastolica: f("88", 0.97, "Tensiunea acum este 146 cu 88"),
      frecventa_cardiaca: f("74", 0.95, "pulsul 74, ritmic"),
      ritm: f("sinusal", 0.92, "EKG-ul de azi arată ritm sinusal"),
      sufluri: f("Fără sufluri.", 0.88, "Inima se aude bine, fără sufluri"),
      semne_de_alarma: f(false, 0.8, "Nu, niciodată în repaus."),
      diagnostic: f(["angină pectorală de efort", "hipertensiune arterială esențială"], 0.81, "Suspicionez angină pectorală de efort"),
      tratament: f(
        [
          { drug: "Aspenter", dose: "75 mg", frequency: "1 dată pe zi", duration: "30 de zile" },
          { drug: "Atorvastatină", dose: "40 mg", frequency: "seara", duration: "30 de zile" },
          { drug: "Concor", dose: "2,5 mg", frequency: "dimineața", duration: "30 de zile" },
        ],
        0.87,
        "Începem atorvastatină 40 de miligrame seara și Concor 2,5 dimineața",
      ),
      recomandari: f(
        "Test de efort EKG săptămâna aceasta. Fără efort fizic mare până la test. Nitroglicerină sublingual la durere, în poziție șezândă. La durere în repaus sau care nu cedează în 5 minute — 112.",
        0.9,
        "Facem un test de efort săptămâna aceasta.",
      ),
      data_control: f(null, 0, null),
    },
  },
  {
    physician: "doctor",
    patientKey: "f03",
    transcript: DOCTOR_TRANSCRIPT,
    fields: {
      motivul_prezentarii: f("Control trimestrial și reînnoirea rețetei. Fără acuze.", 0.94, "Ați venit pentru rețetă?"),
      istoricul_bolii_actuale: f(
        "Tensiuni la domiciliu 125-135/80 mmHg. Amețelile ortostatice au dispărut după ridicarea lentă din pat.",
        0.89,
        "acasă am avut 125, 135 cu 80",
      ),
      istoric_relevant_nou: f(null, 0, null),
      screening_preventiv: f(["tensiune"], 0.82, "Tensiunea acum este 130 cu 78"),
      vaccinari: f("Vaccin antigripal administrat în cabinet.", 0.91, "vă fac azi și vaccinul antigripal"),
      boli_cronice_in_evidenta: f("Hipertensiune arterială esențială — controlată. Dislipidemie mixtă sub statină.", 0.85, null),
      examen_pe_aparate: f(
        "TA 130/78 mmHg, AV 70/min. Zgomote cardiace ritmice, murmur vezicular fiziologic, fără edeme gambiere.",
        0.92,
        "Inima bate ritmic, plămânii sunt curați, nu aveți edeme la picioare",
      ),
      context_social_functional: f(null, 0, null),
      investigatii_efectuate: f(null, 0, null),
      investigatii_recomandate: f("Profil lipidic și creatinină înaintea controlului următor.", 0.88, "Profilul lipidic și creatinina le facem înainte de controlul de peste trei luni."),
      diagnostic: f(["hipertensiune arterială esențială", "dislipidemie mixtă"], 0.83, null),
      plan_terapeutic: f("Se continuă tratamentul antihipertensiv și hipolipemiant. Rețetă compensată pe 90 de zile.", 0.9, "rețeta compensată pe 90 de zile"),
      tratament: f(
        [
          { drug: "Enap", dose: "10 mg", frequency: "dimineața", duration: "90 de zile" },
          { drug: "Tertensif SR", dose: "1,5 mg", frequency: "dimineața", duration: "90 de zile" },
          { drug: "Simvastatin", dose: "20 mg", frequency: "seara", duration: "90 de zile" },
        ],
        0.9,
        "Continuăm Enap 10 miligrame dimineața, Tertensif 1,5 dimineața și Simvastatin 20 seara",
      ),
      urmarire: f("Control peste 3 luni, cu analize.", 0.9, "controlul de peste trei luni"),
    },
  },
];

// ---------------------------------------------------------------------------
// WhatsApp threads (simulated — the demo never sends)
// ---------------------------------------------------------------------------

export type DemoConversation = {
  patientKey: string;
  /** [role, body, minutes relative to `start`] */
  messages: ["patient" | "agent" | "staff", string, number][];
  start: DemoAt;
};

export const CONVERSATIONS: DemoConversation[] = [
  {
    patientKey: "c07",
    start: { day: -1, time: "18:12" },
    messages: [
      ["agent", "Bună ziua! Vă reamintim de programarea de mâine la Dr. Andrei Pop, cardiologie. Confirmați prezența? Răspundeți DA sau NU.", 0],
      ["patient", "DA, vin. Să aduc și carnetul cu tensiunile?", 41],
      ["agent", "Da, vă rugăm să aduceți carnetul cu valorile tensiunii și lista medicamentelor. Vă mulțumim!", 42],
    ],
  },
  {
    patientKey: "f03",
    start: { day: -3, time: "09:05" },
    messages: [
      ["patient", "Bună ziua, mi se termină pastilele de tensiune. Pot veni pentru rețetă?", 0],
      ["agent", "Bună ziua! Vă programez la Dr. Ioana Marin pentru reînnoirea rețetei. Vă convine dimineața, înainte de ora 10?", 1],
      ["patient", "Da, dimineața e bine. Mulțumesc.", 6],
      ["agent", "Am notat. Recepția vă confirmă ora exactă printr-un mesaj.", 7],
    ],
  },
  {
    patientKey: "f04",
    start: { day: -2, time: "20:31" },
    messages: [
      ["patient", "Bună seara, sunt mama lui Matei Florea. Ce vaccin urmează la el și când?", 0],
      ["agent", "Bună seara! Am transmis întrebarea dumneavoastră echipei medicale; asistenta vă răspunde mâine dimineață.", 1],
      ["staff", "Bună dimineața! Matei are vaccinările la zi. Următorul vaccin din calendarul național (dTpa) este la 14 ani. Vă așteptăm la bilanțul anual.", 760],
      ["patient", "Mulțumesc frumos!", 790],
    ],
  },
  {
    patientKey: "f05",
    start: { day: -1, time: "11:47" },
    messages: [
      ["patient", "Bună ziua, încă mă doare spatele. Trebuie să vin la control înainte să mă întorc la muncă?", 0],
      ["agent", "Bună ziua! Da, Dr. Ioana Marin recomandă control la sfârșitul concediului medical. Vă programez în primele zile libere; recepția vă confirmă ora.", 1],
      ["patient", "Bine, mulțumesc.", 15],
    ],
  },
  {
    patientKey: "c02",
    start: { day: -4, time: "10:02" },
    messages: [
      ["patient", "Bună ziua. Nu pot ajunge la controlul de săptămâna viitoare, sunt plecată la fiica mea. Se poate muta?", 0],
      ["agent", "Bună ziua! Sigur. Vă transfer către recepție pentru o nouă dată.", 1],
      ["staff", "Bună ziua, doamna Lupu. Am mutat controlul; veți primi confirmarea cu noua oră.", 35],
    ],
  },
  {
    patientKey: "c06",
    start: { day: -1, time: "07:55" },
    messages: [
      ["patient", "Bună dimineața. Am luat 2 kg în 3 zile și mi s-au umflat gleznele. E normal?", 0],
      ["agent", "Bună dimineața. Am anunțat medicul. Dacă aveți respirație grea sau durere în piept, sunați imediat la 112.", 1],
    ],
  },
];

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

export type DemoTask = {
  assigneeRole: "physician" | "assistant";
  physician: DemoPhysicianKey | null;
  patientKey: string | null;
  source: "reception_handoff" | "urgency_triage" | "followup_urgent" | "followup_attention" | "patient_recall";
  status: "open" | "done";
  reason: string;
  createdAt: DemoAt;
};

export const TASKS: DemoTask[] = [
  { assigneeRole: "assistant", physician: null, patientKey: "f04", source: "reception_handoff", status: "done", reason: "Întrebare despre calendarul de vaccinări al copilului", createdAt: { day: -2, time: "20:32" } },
  { assigneeRole: "assistant", physician: null, patientKey: "c02", source: "reception_handoff", status: "done", reason: "Solicită mutarea controlului", createdAt: { day: -4, time: "10:03" } },
  { assigneeRole: "assistant", physician: null, patientKey: "f03", source: "reception_handoff", status: "open", reason: "Solicită reînnoirea rețetei compensate; verificați cardul de sănătate", createdAt: { day: 0, time: "07:40" } },
  { assigneeRole: "physician", physician: "owner", patientKey: "c06", source: "followup_urgent", status: "open", reason: "Creștere în greutate 2 kg în 3 zile, edeme gambiere — insuficiență cardiacă", createdAt: { day: -1, time: "07:56" } },
  { assigneeRole: "physician", physician: "owner", patientKey: "c04", source: "followup_attention", status: "open", reason: "Răspuns la follow-up: mialgii ușoare sub Crestor 40 mg", createdAt: { day: -2, time: "16:20" } },
  { assigneeRole: "physician", physician: "doctor", patientKey: "f09", source: "patient_recall", status: "open", reason: "Control trimestrial depășit — ultima vizită acum 4 luni", createdAt: { day: -1, time: "06:00" } },
  { assigneeRole: "physician", physician: "doctor", patientKey: "f08", source: "followup_attention", status: "done", reason: "Răspuns la follow-up: fără crize de astm, Ventolin rar", createdAt: { day: -6, time: "12:10" } },
];

// ---------------------------------------------------------------------------
// Patient-proposed updates (pending on purpose) and pre-visit answers
// ---------------------------------------------------------------------------

/**
 * Pending Propuneri de modificare (tier2.patient_proposed_update). Identity
 * ones (demographics) the Recepție may accept; the others only the Medic.
 */
export type DemoProposal = {
  patientKey: string;
  target: "demographics" | "allergy" | "medication" | "history" | "supplement";
  payload: Record<string, unknown>;
  submittedAt: DemoAt;
  /** The Recepția AI heard a new number: the seed adds it to the payload. */
  newPhone?: true;
};

export const PROPOSALS: DemoProposal[] = [
  {
    patientKey: "f03",
    target: "demographics",
    payload: { source: "intake", address: "Str. Fabricii nr. 3, ap. 10, Cluj-Napoca, Cluj" },
    submittedAt: { day: -2, time: "19:20" },
  },
  {
    patientKey: "f07",
    target: "demographics",
    payload: { source: "intake", idDocNumber: "CJ 712904", insurance: { category: "salariat" } },
    submittedAt: { day: -1, time: "21:05" },
  },
  {
    // Declared in the portal: a surgery the Fișă does not hold yet.
    patientKey: "f12",
    target: "history",
    payload: { category: "surgical", description: "Apendicectomie laparoscopică, 2014, fără complicații" },
    submittedAt: { day: -3, time: "20:40" },
  },
  {
    // Called from a number the Fișă does not hold (Recepția AI, D8).
    patientKey: "f09",
    target: "demographics",
    payload: { source: "reception_ai" },
    newPhone: true,
    submittedAt: { day: -1, time: "08:12" },
  },
];

/** intake_generic answers, attached to the patient's next appointment. */
export const INTAKE_ANSWERS: { patientKey: string; answers: Record<string, unknown>; submittedAt: DemoAt }[] = [
  {
    patientKey: "c07",
    submittedAt: { day: -1, time: "18:55" },
    answers: {
      motivul_vizitei: "Tensiunea îmi rămâne mare dimineața, 150-155 cu 90, și am dureri de cap la ceafă.",
      debut_simptome: "De vreo două luni, și după ce am schimbat pastilele în iulie.",
      tratament_actual: "Prestance 5 mg/5 mg dimineața, Atoris 20 mg seara, glucozamină.",
      alergii: [],
      durere: "3",
    },
  },
  {
    patientKey: "f01",
    submittedAt: { day: -1, time: "20:10" },
    answers: {
      motivul_vizitei: "Control la diabet după consultul de la diabetolog; am nevoie de rețetă.",
      debut_simptome: "",
      tratament_actual: "Siofor 1000 de două ori pe zi, Jardiance 10 dimineața (de la diabetolog), Tritace 5, Atoris 20.",
      alergii: [],
      durere: "1",
    },
  },
];

// ---------------------------------------------------------------------------
// Agenda patients: calendar-only identities
// ---------------------------------------------------------------------------
//
// Calendar-only patients: none today (see AGENDA_COUNT), the 50 documented
// patients fill the calendar. The rest of the calendar is booked by
// these: a name, a phone, a CNP, contact + health-data consents and an
// insurance line — the shape of a patient booked by phone who has not been
// seen yet. Their names are fixed (seed "demo-agenda-v1"), not per day.

// All 50 patients of the cabinet are documented (cardiology*.ts, family*.ts),
// so no calendar-only patients are generated. Kept for a future, bigger
// calendar.
export const AGENDA_COUNT: Record<DemoPhysicianKey, number> = { owner: 0, doctor: 0 };

const FIRST_F = ["Maria", "Elena", "Ana", "Ioana", "Gabriela", "Mihaela", "Cristina", "Adriana", "Carmen", "Laura", "Monica", "Roxana", "Alina", "Lucia", "Irina", "Georgiana", "Oana", "Diana", "Teodora", "Valentina", "Silvia", "Camelia", "Lavinia", "Florentina", "Aurelia"];
const FIRST_M = ["Ion", "Gheorghe", "Vasile", "Mihai", "Dan", "Alexandru", "Ștefan", "Adrian", "Marius", "Bogdan", "Ovidiu", "Răzvan", "Cătălin", "Emil", "Iulian", "Tudor", "Horia", "Paul", "Victor", "Aurel", "Dorin", "Sebastian", "Liviu", "Cornel", "Silviu"];
const FAMILY = ["Popescu", "Ionescu", "Pop", "Rus", "Crișan", "Mureșan", "Moldovan", "Suciu", "Pintea", "Șerban", "Oltean", "Câmpean", "Bota", "Hossu", "Boboș", "Rusu", "Lazăr", "Cristea", "Coman", "Nistor", "Dobrin", "Tămaș", "Pașca", "Mihăilă", "Bărbulescu", "Grigore", "Costea", "Anghel", "Sabău", "Feher", "Chiorean", "Cozma", "Mărginean", "Precup", "Zah"];

export type AgendaPatient = {
  index: number;
  physician: DemoPhysicianKey;
  firstName: string;
  familyName: string;
  sex: "M" | "F";
  /** Authored "YYYY-MM-DD". */
  dob: string;
  cnas: CnasClass;
};

/** Deterministic agenda patients; `taken` = documented full names to avoid. */
export function agendaPatients(rng: Prng, firstIndex: number, taken: Set<string>): AgendaPatient[] {
  const out: AgendaPatient[] = [];
  const used = new Set(taken);
  let index = firstIndex;
  for (const physician of ["owner", "doctor"] as const) {
    for (let i = 0; i < AGENDA_COUNT[physician]; i++) {
      let firstName: string;
      let familyName: string;
      let sex: "M" | "F";
      do {
        sex = rng.next() < 0.52 ? "F" : "M";
        firstName = rng.pick(sex === "F" ? FIRST_F : FIRST_M);
        familyName = rng.pick(FAMILY);
      } while (used.has(`${firstName} ${familyName}`));
      used.add(`${firstName} ${familyName}`);
      // Cardiology skews older; family medicine has children too.
      const year =
        physician === "owner"
          ? 1940 + rng.int(50)
          : rng.next() < 0.15
            ? 2010 + rng.int(13)
            : 1942 + rng.int(62);
      const month = 1 + rng.int(12);
      const day = 1 + rng.int(28);
      out.push({
        index: index++,
        physician,
        firstName,
        familyName,
        sex,
        dob: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
        cnas: rng.next() < 0.85 ? "insured" : "uninsured",
      });
    }
  }
  return out;
}
