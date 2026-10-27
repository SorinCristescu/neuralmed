// PROTOTYPE (#81), throwaway: the portal's mock world. Nothing here reaches a
// database; state lives in memory (store.tsx).

export type PersonId = "ana" | "matei";
export type FamilyColor = "rose" | "sky" | "olive" | "plum";
export type Person = { id: PersonId; name: string; short: string; relation: "eu" | "în grija mea"; age: number; color: FamilyColor };

export const ACCOUNT = { name: "Ana Popescu", email: "ana.popescu@example.com" };

export const PERSONS: Person[] = [
  { id: "ana", name: "Ana Popescu", short: "Ana", relation: "eu", age: 41, color: "rose" },
  { id: "matei", name: "Matei Popescu", short: "Matei", relation: "în grija mea", age: 7, color: "sky" },
];

export type Cabinet = { id: string; name: string; specialty: string; address: string; phone: string; doctors: string[] };

export const CABINETS: Cabinet[] = [
  { id: "cardio", name: "Cardio Plus", specialty: "Cardiologie", address: "Strada Republicii 12, Cluj-Napoca", phone: "0264 111 222", doctors: ["Dr. Mihai Ionescu", "Dr. Elena Radu"] },
  { id: "derma", name: "Dermamed", specialty: "Dermatologie", address: "Calea Dorobanților 45, Cluj-Napoca", phone: "0264 333 444", doctors: ["Dr. Ioana Marin"] },
  { id: "pedia", name: "Pediatrie Zâmbet", specialty: "Pediatrie", address: "Strada Observatorului 3, Cluj-Napoca", phone: "0264 555 666", doctors: ["Dr. Radu Ciortea"] },
];

export const cabinetById = (id: string) => CABINETS.find((c) => c.id === id)!;
export const personById = (id: PersonId) => PERSONS.find((p) => p.id === id)!;

export type ApptStatus = "booked" | "confirmed" | "completed" | "cancelled";
export type Appointment = {
  id: string;
  personId: PersonId;
  cabinetId: string;
  doctor: string;
  visitType: string;
  date: string; // display, Romanian
  day: string; // AAAA-LL-ZZ, for sorting and the calendar
  time: string;
  durationMin: number;
  status: ApptStatus;
  /** The cabinet's self-service window: moving and cancelling close at this. */
  changeUntil: string;
  changeOpen: boolean;
  summary?: string;
};

export const APPOINTMENTS: Appointment[] = [
  { id: "a1", personId: "ana", cabinetId: "cardio", doctor: "Dr. Mihai Ionescu", visitType: "Control cardiologie", date: "miercuri, 28 octombrie", day: "2026-10-28", time: "10:00", durationMin: 20, status: "booked", changeUntil: "azi, 27 octombrie, ora 18:00", changeOpen: true },
  { id: "a2", personId: "matei", cabinetId: "pedia", doctor: "Dr. Radu Ciortea", visitType: "Consultație pediatrie", date: "luni, 2 noiembrie", day: "2026-11-02", time: "09:30", durationMin: 30, status: "booked", changeUntil: "duminică, 1 noiembrie, ora 09:30", changeOpen: true },
  { id: "a3", personId: "ana", cabinetId: "derma", doctor: "Dr. Ioana Marin", visitType: "Consultație dermatologie", date: "luni, 9 noiembrie", day: "2026-11-09", time: "16:00", durationMin: 30, status: "confirmed", changeUntil: "duminică, 8 noiembrie, ora 16:00", changeOpen: true },
  { id: "a4", personId: "ana", cabinetId: "cardio", doctor: "Dr. Mihai Ionescu", visitType: "Consultație cardiologie", date: "sâmbătă, 17 octombrie", day: "2026-10-17", time: "11:00", durationMin: 30, status: "completed", changeUntil: "", changeOpen: false, summary: "Tensiunea a fost puțin crescută. Medicul a ajustat doza de Enalapril și a cerut analize de sânge. Control peste o lună." },
  { id: "a5", personId: "matei", cabinetId: "pedia", doctor: "Dr. Radu Ciortea", visitType: "Control pediatrie", date: "joi, 3 septembrie", day: "2026-09-03", time: "08:30", durationMin: 20, status: "completed", changeUntil: "", changeOpen: false, summary: "Control de rutină înainte de școală. Creștere și dezvoltare normale." },
];

export type FormStatus = "pending" | "completed" | "in_office";
export type Form = {
  id: string;
  personId: PersonId;
  appointmentId: string;
  name: string;
  kind: "chestionar" | "consimțământ" | "declarație";
  status: FormStatus;
  completedAt?: string;
  minutes: number;
};

export const FORMS: Form[] = [
  { id: "f1", personId: "ana", appointmentId: "a1", name: "Chestionar pre-consultație", kind: "chestionar", status: "pending", minutes: 3 },
  { id: "f2", personId: "ana", appointmentId: "a1", name: "Antecedente și medicație", kind: "declarație", status: "completed", completedAt: "15 octombrie", minutes: 4 },
  { id: "f3", personId: "matei", appointmentId: "a2", name: "Consimțământ prelucrare date de sănătate (GDPR)", kind: "consimțământ", status: "pending", minutes: 1 },
  { id: "f4", personId: "matei", appointmentId: "a2", name: "Consimțământ pentru înregistrarea consultației", kind: "consimțământ", status: "in_office", minutes: 1 },
  { id: "f5", personId: "ana", appointmentId: "a3", name: "Chestionar dermatologic", kind: "chestionar", status: "completed", completedAt: "20 octombrie", minutes: 3 },
];

export type Message = { id: string; from: "patient" | "cabinet"; author: string; text: string; time: string };
export type Thread = { cabinetId: string; personId: PersonId; unread: number; messages: Message[] };

export const THREADS: Thread[] = [
  {
    cabinetId: "cardio",
    personId: "ana",
    unread: 1,
    messages: [
      { id: "m1", from: "patient", author: "Ana Popescu", text: "Bună ziua. Pot veni mâine cu 15 minute mai devreme? Am o ședință la 11.", time: "ieri, 17:42" },
      { id: "m2", from: "cabinet", author: "Recepția Cardio Plus", text: "Bună ziua, doamna Popescu. Da, vă așteptăm de la 9:45. Vă rugăm să completați chestionarul înainte, din portal.", time: "azi, 08:10" },
    ],
  },
  { cabinetId: "pedia", personId: "matei", unread: 0, messages: [] },
  { cabinetId: "derma", personId: "ana", unread: 0, messages: [] },
];

export type Lab = { id: string; personId: PersonId; test: string; value: string; unit: string; range: string; out: "high" | "low" | null; date: string; history: number[] };

export const LABS: Lab[] = [
  { id: "l1", personId: "ana", test: "Colesterol total", value: "245", unit: "mg/dL", range: "sub 200", out: "high", date: "15 octombrie", history: [212, 228, 245] },
  { id: "l2", personId: "ana", test: "LDL colesterol", value: "160", unit: "mg/dL", range: "sub 130", out: "high", date: "15 octombrie", history: [140, 151, 160] },
  { id: "l3", personId: "ana", test: "Hemoglobină", value: "13,2", unit: "g/dL", range: "de la 12 până la 16", out: null, date: "15 octombrie", history: [13.0, 13.4, 13.2] },
  { id: "l4", personId: "ana", test: "Glicemie", value: "92", unit: "mg/dL", range: "de la 70 până la 100", out: null, date: "15 octombrie", history: [95, 90, 92] },
];

export type Doc = { id: string; personId: PersonId; cabinetId: string; title: string; kind: string; date: string; isNew: boolean };

export const DOCS: Doc[] = [
  { id: "d1", personId: "ana", cabinetId: "cardio", title: "Scrisoare medicală", kind: "Scrisoare", date: "17 octombrie", isNew: true },
  { id: "d2", personId: "ana", cabinetId: "cardio", title: "Trimitere pentru analize", kind: "Trimitere", date: "17 octombrie", isNew: false },
  { id: "d3", personId: "matei", cabinetId: "pedia", title: "Adeverință medicală pentru școală", kind: "Adeverință", date: "3 septembrie", isNew: false },
];

export type Note = { id: string; personId: PersonId; cabinetId: string; doctor: string; date: string; text: string; isNew: boolean };

export const NOTES: Note[] = [
  { id: "n1", personId: "ana", cabinetId: "cardio", doctor: "Dr. Mihai Ionescu", date: "22 octombrie", isNew: true, text: "Am văzut analizele din 15 octombrie. Colesterolul a crescut puțin; discutăm la controlul de mâine. Până atunci continuați tratamentul ca până acum." },
];

export type Rx = { id: string; personId: PersonId; drug: string; dose: string; doctor: string; date: string };
export const PRESCRIPTIONS: Rx[] = [
  { id: "r1", personId: "ana", drug: "Enalapril 10 mg", dose: "un comprimat dimineața", doctor: "Dr. Mihai Ionescu", date: "17 octombrie" },
];

export type FollowUp = { id: string; personId: PersonId; cabinetId: string; doctor: string; title: string; due: string; done: boolean };
export const FOLLOWUPS: FollowUp[] = [
  { id: "fu1", personId: "ana", cabinetId: "cardio", doctor: "Dr. Mihai Ionescu", title: "Cum vă simțiți după schimbarea dozei?", due: "până pe 30 octombrie", done: false },
];

export const CONSENTS = [
  { id: "c1", personId: "ana" as PersonId, cabinetId: "cardio", name: "Prelucrarea datelor de sănătate", since: "17 octombrie 2026", active: true },
  { id: "c2", personId: "ana" as PersonId, cabinetId: "cardio", name: "Contact pentru controale (rechemare)", since: "17 octombrie 2026", active: true },
  { id: "c3", personId: "matei" as PersonId, cabinetId: "pedia", name: "Prelucrarea datelor de sănătate", since: "3 septembrie 2026", active: true },
];

export const VISIT_TYPES_ONLINE: Record<string, { name: string; minutes: number; price: string }[]> = {
  cardio: [
    { name: "Consultație cardiologie", minutes: 30, price: "250 de lei" },
    { name: "Control cardiologie", minutes: 20, price: "150 de lei" },
  ],
  derma: [{ name: "Consultație dermatologie", minutes: 30, price: "300 de lei" }],
  pedia: [
    { name: "Consultație pediatrie", minutes: 30, price: "200 de lei" },
    { name: "Vaccinare", minutes: 15, price: "100 de lei" },
  ],
};

export const SLOT_DAYS = [
  { day: "joi, 29 octombrie", short: "Joi 29", slots: ["09:00", "09:30", "11:00", "14:30"] },
  { day: "vineri, 30 octombrie", short: "Vin 30", slots: ["08:30", "10:00", "10:30", "15:00", "15:30"] },
  { day: "luni, 2 noiembrie", short: "Lun 2", slots: ["12:00", "13:30"] },
  { day: "marți, 3 noiembrie", short: "Mar 3", slots: ["09:00", "09:30", "10:00", "16:00"] },
];
