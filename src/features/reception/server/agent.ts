import { createHash } from "node:crypto";

import type Anthropic from "@anthropic-ai/sdk";
import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { z } from "zod";

import {
  appendAgentMessage,
  loadConversation,
  recordCommitted,
  setPendingStaged,
  setBookingEmail,
  setProxyDetails,
  setUnverifiedClaim,
  type BookingEmail,
  type ProxyDetails,
  type ConversationMessage,
} from "@/features/reception/server/conversation";
import { sendBookingConfirmation } from "@/features/reception/server/messages";
import { stampSessionOutcome } from "@/features/reception/server/sessionLog";
import {
  bookingSummary,
  cancellationSummary,
  commitStagedAction,
  formatWhen,
  rescheduleSummary,
  stageAction,
} from "@/features/reception/server/staging";
import { classifyReconfirmReply } from "@/features/reception/server/reconfirm";
import { createSystemTask } from "@/features/tasks/server/tasks";
import { trackServer } from "@/lib/analytics-server";
import { listProviders } from "@/features/schedule/server/appointments";
import { phoneVariants, toE164 } from "@/lib/phone";
import { sameFullName, samePerson } from "@/features/patients/match";
import { listSlots } from "@/features/schedule/server/slots";
import { systemPracticeContext } from "@/lib/auth/context";
import { runClaude } from "@/lib/ai/client";
import {
  buildReceptionSystemPrompt,
  RECEPTION_FALLBACK_RO,
  RECEPTION_HANDOFF_RO,
  receptionGreeting,
} from "@/lib/ai/prompts/reception";
import { runWithAuditedSystemContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  appointments,
  cabinetTelephony,
  memberAvailability,
  members,
  practices,
  visitTypes,
} from "@/lib/db/tier1/schema";
import { formatAppTime } from "@/lib/datetime";
import { isDemo } from "@/lib/demo/mode";
import { emit, type ReceptionHooks } from "@/features/reception/server/trace";
import { RECEPTION_DECLINE_RO, type ResolvedReceptionConfig } from "@/features/reception/config/defaults";
import { RECEPTION_GOODBYE_RO, RECEPTION_TRANSFER_RO } from "@/lib/ai/prompts/reception";
import { selfServiceHours, tooCloseMessage } from "@/features/reception/selfService";
import { usesInformalAddress } from "@/features/reception/register";
import {
  COMPLAINT_LINE,
  lateLine,
  lateToleranceMinutes,
  MESSAGE_KINDS,
  MESSAGE_LINE,
  MESSAGE_TOPIC_RO,
} from "@/features/reception/callMessages";
import { formStepBlock } from "@/features/reception/formStep";
import { bookingEmailBlock, parseBookingEmail } from "@/features/reception/bookingEmail";
import { calendarBlock } from "@/features/reception/calendarBlock";
import { replyProblem } from "@/features/reception/replyGuards";
import { callerOnNumber, isMinorOn } from "@/features/patients/match";
import type { BookingDependent } from "@/features/schedule/server/appointments";
import { finishFormStep, openFormStep } from "@/features/reception/server/formStep";
import { sendsBookingConfirmation } from "@/features/reception/commitOutcome";

// WhatsApp reception agent (TASK-051, FR-016/US-011a): Claude tool-use over
// the calendar functions, running under the member-less SYSTEM context.
// Invariants enforced HERE, not in the prompt:
//   - triage already ran (TASK-050) and a frozen thread never reaches a model;
//   - the patient's phone comes from the conversation row — `book` takes only
//     a name, so the model cannot book against an invented number;
//   - every calendar mutation goes through the same practice-scoped schedule
//     functions the staff UI uses (double-booking stays a DB guarantee);
//   - the transparency line is prepended deterministically to the first
//     reply of a thread;
//   - Haiku first, ONE Sonnet retry on a low-confidence turn (FR-016), then
//     the deterministic fallback; the second failed turn hands off to staff.

const MAX_STEPS = 8; // tool-use round-trips per turn
const HISTORY_LIMIT = 30; // thread messages sent to the model
// Slots per check_availability result. The patient is never read this list — the
// flow asks for a preferred hour and offers at most three free times either
// side of it (prompt P7) — but the model needs the day WHOLE to find those
// neighbours. A 09:00–17:00 day of 30-minute consultations is 16 slots, so at
// 12 the afternoon was cut off and "nothing later that day" could be said of a
// day with free slots. `totalInWindow` still reports the true count.
const SLOT_LIMIT = 24;
const DEFAULT_SEARCH_DAYS = 14;

// Exported for the invariant test: the reception agent has NO tool that writes
// to tier2.patients. Patient rows are created by the booking funnel at commit,
// behind the stage → read-back → confirm gate. A "register_patient" tool would
// be a model-driven PHI write and would have to duplicate resolvePatient's
// advisory lock and shared-phone rename rule.
export const TOOLS: Anthropic.Tool[] = [
  {
    name: "list_doctors",
    description:
      "Listează medicii cabinetului, opțional filtrați după specialitate (ex: 'cardiologie').",
    input_schema: {
      type: "object",
      properties: { specialty: { type: "string" } },
    },
  },
  {
    name: "check_availability",
    description:
      "Intervalele libere pentru un tip de vizită. Fără physicianId caută la TOȚI medicii eligibili (specialitatea tipului de vizită) și returnează cele mai devreme intervale; cu physicianId caută doar la acel medic.",
    input_schema: {
      type: "object",
      properties: {
        visitTypeId: { type: "string" },
        physicianId: { type: "string" },
        from: {
          type: "string",
          description: "Începutul căutării, ISO 8601. Implicit: acum.",
        },
        days: { type: "integer", minimum: 1, maximum: 31 },
      },
      required: ["visitTypeId"],
    },
  },
  {
    name: "stage_booking",
    description:
      "PREGĂTEȘTE o programare și returnează rezumatul de citit pacientului. NU creează nimic. După ce citiți rezumatul și pacientul spune explicit „da”, apelați commit_action cu stagedId.",
    input_schema: {
      type: "object",
      properties: {
        visitTypeId: { type: "string" },
        physicianId: { type: "string" },
        startsAt: { type: "string", description: "ISO 8601" },
        patientName: { type: "string", description: "Numele complet al pacientului" },
        email: {
          type: "string",
          description:
            "Adresa de email a pacientului (pentru un copil, a părintelui), scrisă corect din ce a dictat și confirmată de el după ce i-ai citit-o literă cu literă. Lipsește când pacientul nu are email sau nu a reușit să-l dicteze.",
        },
        previousPhone: {
          type: "string",
          description:
            "DOAR pentru pacient care spune că a mai fost la cabinet de pe alt număr: numărul vechi. Se trimite împreună cu birthYear.",
        },
        birthYear: {
          type: "integer",
          description: "Anul nașterii, pentru verificarea identității la previousPhone.",
        },
        forOther: {
          type: "object",
          description:
            "DOAR când programarea NU este pentru cel care sună (își programează copilul, un părinte, soțul/soția…). patientName este atunci numele pacientului, nu al apelantului.",
          properties: {
            relation: {
              type: "string",
              enum: ["copil", "părinte", "soț/soție", "altă rudă", "altă persoană"],
              description: "Ce este pacientul pentru cel care sună.",
            },
            dateOfBirth: {
              type: "string",
              description: "Data nașterii pacientului, YYYY-MM-DD. Obligatorie pentru un copil.",
            },
            callerName: { type: "string", description: "Numele complet al celui care sună, dacă l-a spus." },
          },
          required: ["relation"],
        },
      },
      required: ["visitTypeId", "physicianId", "startsAt", "patientName"],
    },
  },
  {
    name: "stage_reschedule",
    description:
      "PREGĂTEȘTE mutarea unei programări existente și returnează rezumatul vechi→nou. NU mută nimic. Confirmarea se face prin commit_action.",
    input_schema: {
      type: "object",
      properties: {
        appointmentId: { type: "string" },
        startsAt: { type: "string", description: "ISO 8601" },
      },
      required: ["appointmentId", "startsAt"],
    },
  },
  {
    name: "stage_cancellation",
    description:
      "PREGĂTEȘTE anularea unei programări și returnează rezumatul. NU anulează nimic. Confirmarea se face prin commit_action.",
    input_schema: {
      type: "object",
      properties: {
        appointmentId: { type: "string" },
        reason: { type: "string" },
      },
      required: ["appointmentId"],
    },
  },
  {
    name: "commit_action",
    description:
      "Execută acțiunea pregătită. Apelați DOAR după ce ați citit rezumatul cu voce tare și pacientul a confirmat explicit. patientConfirmed trebuie să fie true.",
    input_schema: {
      type: "object",
      properties: {
        stagedId: { type: "string" },
        patientConfirmed: {
          type: "boolean",
          description: "true doar dacă pacientul a spus explicit da/confirm.",
        },
      },
      required: ["stagedId", "patientConfirmed"],
    },
  },
  {
    name: "get_clinic_info",
    description:
      "Informații despre cabinet: adresă, oraș, telefon, program, medici, specialități și — dacă este activată comunicarea lor — prețuri. Folosiți pentru întrebări de tip „unde sunteți”, „ce program aveți”, „cât costă”.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "handoff",
    description:
      "Predă conversația unui coleg uman de la recepție — când cererea nu poate fi rezolvată cu instrumentele sau pacientul cere un om.",
    input_schema: {
      type: "object",
      properties: { reason: { type: "string" } },
      required: ["reason"],
    },
  },
];

// Voice-only tools (docs/plans/receptie-ai-v2.md §4.7): a message for the
// cabinet, a live transfer to a person, and hanging up. WhatsApp keeps
// `handoff` alone.
export const VOICE_TOOLS: Anthropic.Tool[] = [
  {
    name: "set_form_delivery",
    description:
      "DOAR în etapa formularului de pre-consultație (pacient nou, după programare): cum primește pacientul linkul. whatsapp = folosește WhatsApp pe numărul de pe care sună; email = nu folosește WhatsApp și a dat o adresă (citită înapoi literă cu literă și confirmată); in_office = nici WhatsApp, nici email — completează la cabinet și vine cu 15 minute mai devreme. Întoarce în \"say\" fraza de spus.",
    input_schema: {
      type: "object",
      properties: {
        channel: { type: "string", enum: ["whatsapp", "email", "in_office"] },
        email: { type: "string", description: "Adresa de email, doar pentru channel email." },
      },
      required: ["channel"],
    },
  },
  {
    name: "take_message",
    description:
      "Lasă un mesaj pentru cabinet. Folosește-l pentru cereri pe care nu le poți rezolva tu: întârzieri (kind intarziere, cu minutesLate), reclamații (reclamatie), rezultate, rețete, documente, întrebări la care nu ai date, sau când un transfer nu e posibil ori nu a răspuns nimeni (altele). Notează motivul într-o frază și detaliile spuse de pacient; telefonul de contact implicit este cel de pe care sună. NU îl folosi pentru programări, mutări sau anulări pe care le poți face cu celelalte instrumente. După ce l-ai apelat, spune EXACT fraza din câmpul \"say\" al rezultatului.",
    input_schema: {
      type: "object",
      properties: {
        kind: {
          type: "string",
          enum: ["intarziere", "reclamatie", "rezultate", "reteta", "documente", "altele"],
          description: "Tipul cererii.",
        },
        minutesLate: { type: "integer", description: "Doar pentru intarziere: cu câte minute întârzie pacientul." },
        appointmentId: {
          type: "string",
          description: "Doar pentru intarziere, când pacientul are mai multe programări azi: la care întârzie.",
        },
        reason: { type: "string", description: "Motivul, într-o frază (ex: „rețetă pentru tratamentul de tensiune”)." },
        details: { type: "string", description: "Detalii utile spuse de pacient, fără date medicale în plus." },
        contactPhone: { type: "string", description: "Doar dacă pacientul a cerut să fie sunat pe alt număr decât cel de pe care sună." },
        urgent: { type: "boolean", description: "true doar dacă pacientul spune că e urgent (dar nu o urgență medicală — aceea merge la 112)." },
      },
      required: ["reason"],
    },
  },
  {
    name: "transfer_to_human",
    description:
      "Face legătura apelului cu un coleg de la recepție (telefonul asistentei). Folosește-l DOAR când pacientul cere explicit să vorbească cu un om sau cererea chiar are nevoie de un om acum. Dacă instrumentul răspunde ok:false, spune pe scurt că legătura nu se poate face acum și oferă să lași un mesaj (take_message). Dacă răspunde ok:true, nu mai spune nimic: sistemul anunță transferul.",
    input_schema: {
      type: "object",
      properties: {
        summary: { type: "string", description: "Rezumat de o frază pentru colegul care preia: cine sună și ce vrea." },
      },
      required: ["summary"],
    },
  },
  {
    name: "end_call",
    description:
      "Închide apelul. Folosește-l când pacientul a spus că nu mai dorește nimic (după „Vă mai pot ajuta cu ceva?”), după un număr greșit, sau după a treia cerere în afara ariei. Scrie în același răspuns o frază scurtă de rămas-bun, care se rostește înainte de închidere. Nu îl folosi cât timp aștepți un răspuns de la pacient.",
    input_schema: {
      type: "object",
      properties: { reason: { type: "string" } },
      required: [],
    },
  },
];

const listProvidersInput = z.object({ specialty: z.string().optional() });
const listSlotsInput = z.object({
  visitTypeId: z.uuid(),
  physicianId: z.uuid().optional(),
  from: z.string().optional(),
  days: z.number().int().min(1).max(31).optional(),
});
const stageBookingInput = z.object({
  visitTypeId: z.uuid(),
  physicianId: z.uuid(),
  startsAt: z.string(),
  patientName: z.string().min(3).max(255),
  // Checked on its own (parseBookingEmail): a bad address goes back to the model
  // as a question to ask again, not as a malformed call.
  email: z.string().max(200).optional(),
  previousPhone: z.string().min(5).max(32).optional(),
  birthYear: z.number().int().min(1900).max(2100).optional(),
  forOther: z
    .object({
      relation: z.enum(["copil", "părinte", "soț/soție", "altă rudă", "altă persoană"]),
      dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      callerName: z.string().trim().min(2).max(255).optional(),
    })
    .optional(),
});
const stageRescheduleInput = z.object({
  appointmentId: z.uuid(),
  startsAt: z.string(),
});
const stageCancellationInput = z.object({
  appointmentId: z.uuid(),
  reason: z.string().max(500).optional(),
});
const commitInput = z.object({
  stagedId: z.uuid(),
  // No default: the model must state the confirmation, never omit it into
  // one. A missing field fails validation rather than committing.
  patientConfirmed: z.boolean(),
});
const handoffInput = z.object({ reason: z.string().max(500) });
const takeMessageInput = z.object({
  kind: z.enum(MESSAGE_KINDS).default("altele"),
  minutesLate: z.number().int().min(1).max(240).optional(),
  appointmentId: z.uuid().optional(),
  reason: z.string().trim().min(3).max(300),
  details: z.string().trim().max(1000).optional(),
  contactPhone: z.string().trim().max(32).optional(),
  urgent: z.boolean().optional(),
});
const formDeliveryInput = z.discriminatedUnion("channel", [
  z.object({ channel: z.literal("whatsapp") }),
  z.object({ channel: z.literal("email"), email: z.string().trim().toLowerCase().email().max(200) }),
  z.object({ channel: z.literal("in_office") }),
]);
const transferInput = z.object({ summary: z.string().trim().min(3).max(300) });

class ToolInputError extends Error {}

type AgentDeps = {
  runClaudeFn?: typeof runClaude;
  // Channel-specific system-prompt addendum (TASK-074): the voice path
  // appends spoken-style rules; the agent logic/tools stay identical.
  systemExtra?: string;
  /** Configurare recepție (voice path only); absent = the code as written. */
  config?: ResolvedReceptionConfig;
  /** Voice: the turn asks the relay to hang up, or to transfer the call. */
  onCallAction?: (action: VoiceCallAction) => void;
  /** Set by runReceptionAgent for tools that file work against the thread. */
  conversationId?: string;
} & ReceptionHooks;

export type VoiceCallAction =
  | { type: "hangup" }
  | { type: "transfer"; to: string; summary: string };

// Upcoming appointments for this phone at this practice — the model's
// reschedule/cancel universe AND the ownership boundary: an appointmentId
// outside this set is refused (phase-3 review — a leaked UUID must not let
// one patient mutate another's appointment). Lookup tries BOTH Romanian
// phone spellings (staff-typed national vs channel E.164). Patient
// resolution runs under the system context, so only patients visible to
// this practice (registrar / visit / consent) can surface.
export type CallerAppointment = {
  appointmentId: string;
  /** Set when several patients share the phone: whose appointment it is. */
  patientName?: string;
  startsAt: string;
  startsAtLocal: string;
  physicianName: string;
  visitTypeName: string;
  status: string;
};

export type CallerContext = {
  /** null when no patient of this practice carries this phone. */
  caller: { givenName: string | null; hasEmail: boolean } | null;
  /** The other patients registered on this phone (family). */
  sharedWith: { name: string; minor: boolean }[];
  appointments: CallerAppointment[];
};

// Who is calling, and what they already have booked — one query for both.
//
// The identity half exists so the agent can greet a returning patient by name
// instead of asking for it again (§ reception flow I1). It is INJECTED into
// the prompt rather than exposed as a lookup tool on purpose: a tool that
// resolves patients from model-supplied details would let the model probe the
// database with guesses, while this only ever answers about the number the
// channel itself delivered.
async function callerContextForPhone(
  practiceId: string,
  phone: string,
  /** Appointments starting after this instant (default: now). */
  opts: { since?: Date } = {},
): Promise<CallerContext> {
  const hashes = phoneVariants(phone).map((v) =>
    createHash("sha256").update(v).digest("hex"),
  );
  const patientRows = await runWithAuditedSystemContext(
    practiceId,
    { action: "patient.read", resourceTable: "tier2.patients" },
    async (tx) =>
      (await tx.execute(sql`
        select id, first_name, full_name, email, date_of_birth,
               legal_guardian is not null as has_guardian
        from tier2.patients
        where phone_hash in (${sql.join(hashes.map((h) => sql`${h}`), sql`, `)})
        order by created_at
      `)) as unknown as {
        id: string;
        first_name: string | null;
        full_name: string;
        email: string | null;
        date_of_birth: string | null;
        has_guardian: boolean;
      }[],
  );
  // A minor on the number is never the caller.
  const minor = (p: (typeof patientRows)[number]) => p.has_guardian || isMinorOn(p.date_of_birth);
  // A phone can carry more than one patient — a family shares a number, which
  // is exactly why there is no unique constraint on it. Only the one adult on
  // it is greeted as the caller; with several, nobody is (spec #1, D8). The
  // appointment list below still spans all of them, so a mother calling about
  // her child's appointment still finds it.
  const callerId = callerOnNumber(
    patientRows.map((p) => ({ id: p.id, dateOfBirth: p.date_of_birth, hasGuardian: p.has_guardian })),
  ).caller?.id;
  const primary = patientRows.find((p) => p.id === callerId);
  const caller = primary
    ? {
        // The FULL name: the caller's spoken name is matched against it, and
        // the agent addresses them by surname ("domnule Test"), never by a
        // first name after "domnul" ("domnul Ion").
        givenName: primary.full_name ?? primary.first_name ?? null,
        hasEmail: Boolean(primary.email),
      }
    : null;
  if (patientRows.length === 0) return { caller: null, sharedWith: [], appointments: [] };
  const shared = patientRows.length > 1;
  const sharedWith = patientRows
    .filter((p) => p !== primary)
    .map((p) => ({ name: p.full_name, minor: minor(p) }));
  const nameOf = new Map(patientRows.map((p) => [p.id, p.full_name]));

  const rows = await db1
    .select({
      appointmentId: appointments.id,
      patientRef: appointments.patientRef,
      startsAt: appointments.startsAt,
      status: appointments.status,
      physicianName: members.displayName,
      visitTypeName: visitTypes.name,
    })
    .from(appointments)
    .innerJoin(members, eq(members.id, appointments.physicianId))
    .innerJoin(visitTypes, eq(visitTypes.id, appointments.visitTypeId))
    .where(
      and(
        eq(appointments.practiceId, practiceId),
        inArray(
          appointments.patientRef,
          patientRows.map((p) => p.id),
        ),
        inArray(appointments.status, ["booked", "confirmed"]),
        gt(appointments.startsAt, opts.since ?? new Date()),
      ),
    )
    .orderBy(appointments.startsAt);

  const appointments2 = rows.map((r) => ({
    appointmentId: r.appointmentId,
    ...(shared && r.patientRef ? { patientName: nameOf.get(r.patientRef) } : {}),
    startsAt: new Date(r.startsAt).toISOString(),
    // The human form the model reads back — same formatter as the staged
    // read-backs, so the patient hears one style of date everywhere.
    startsAtLocal: formatWhen(new Date(r.startsAt).toISOString()),
    physicianName: r.physicianName,
    visitTypeName: r.visitTypeName,
    status: r.status,
  }));
  return { caller, sharedWith, appointments: appointments2 };
}

// Ownership boundary for mutations on EXISTING appointments (phase-3
// review): the model may only touch appointments that belong to the
// conversation's phone — a UUID from anywhere else gets the same GONE a
// nonexistent appointment would, leaking nothing.
const NOT_YOUR_APPOINTMENT = {
  ok: false as const,
  error: { code: "GONE", message: "Programarea nu există." },
};

async function ownsAppointment(
  practiceId: string,
  patientPhone: string,
  appointmentId: string,
): Promise<boolean> {
  const own = await callerContextForPhone(practiceId, patientPhone);
  return own.appointments.some((a) => a.appointmentId === appointmentId);
}

// Execute one tool call. Schedule failures (CONFLICT with alternatives,
// GONE, VALIDATION) are results the model should see and recover from, not
// errors; only malformed input throws (an escalation signal).
// Returning patient calling from a NEW number (spec §3.2). Verification is
// deliberately server-side and two-factor: the stated OLD number finds the
// record, and the record must carry a birth date whose year the caller can
// state. A record WITHOUT a stored birth date cannot be second-factored, so
// it is NOT linkable — a fresh record is the safe duplicate (staff can merge)
// while a wrong link hands a stranger someone else's appointment history.
// One generic failure message for every cause (number unknown, name or year
// mismatch, no DOB): a distinguishable answer would be a probing oracle.
const LINK_FAILED =
  "Nu am putut confirma identitatea pe baza acestor date. Continuați " +
  "programarea normal, fără numărul anterior — se va crea o fișă nouă. " +
  "Nu îi spuneți pacientului dacă numărul există sau nu în evidență.";

async function verifyReturningPatient(
  practiceId: string,
  input: { name: string; previousPhone: string; birthYear?: number },
): Promise<{ ok: true; patientId: string } | { ok: false; error: string; similar: string[] }> {
  const hashes = phoneVariants(input.previousPhone).map((v) =>
    createHash("sha256").update(v).digest("hex"),
  );
  const rows = await runWithAuditedSystemContext(
    practiceId,
    { action: "patient.read", resourceTable: "tier2.patients" },
    async (tx) =>
      (await tx.execute(sql`
        select id, full_name, date_of_birth from tier2.patients
        where phone_hash in (${sql.join(hashes.map((h) => sql`${h}`), sql`, `)})
        order by created_at
      `)) as unknown as {
        id: string;
        full_name: string;
        date_of_birth: string | null;
      }[],
  );
  if (input.birthYear) {
    for (const row of rows) {
      if (!row.date_of_birth) continue;
      if (new Date(row.date_of_birth).getFullYear() !== input.birthYear) continue;
      if (sameFullName(row.full_name, input.name)) {
        return { ok: true, patientId: row.id };
      }
    }
  }
  // Not linkable — but the records on that number whose name fits may still
  // be this person: the new record will carry Posibil duplicat against them.
  return { ok: false, error: LINK_FAILED, similar: rows.filter((r) => samePerson(r.full_name, input.name)).map((r) => r.id) };
}

// Per-cabinet policy: changes closer than this to the appointment are a
// human decision (no-show fees, squeezing someone in) — the agent refuses
// server-side; prompt text alone is not an enforcement (spec §5/§6). Set in
// Organizație › Recepție (selfService.ts).
async function minHoursBeforeFor(practiceId: string): Promise<number> {
  const row = await db1.query.practices.findFirst({
    where: eq(practices.id, practiceId),
    columns: { settings: true },
  });
  return selfServiceHours(row?.settings);
}

function tooCloseError(minHours: number, channel: "whatsapp" | "phone_ai") {
  return { ok: false as const, error: tooCloseMessage(minHours, channel) };
}

/**
 * A late arrival: tell the cabinet which of today's appointments, by how
 * much. Within the cabinet's tolerance it is only announced; beyond it the
 * task is urgent and the caller hears that a colleague will call back.
 */
async function announceLate(
  practiceId: string,
  patientPhone: string,
  contact: string,
  input: { minutesLate?: number; appointmentId?: string; reason: string; details?: string },
  conversationId: string | null,
): Promise<unknown> {
  if (!input.minutesLate) {
    return { ok: false, error: "Întreabă cu câte minute întârzie pacientul și trimite minutesLate." };
  }
  // An appointment that already started still counts: people call late.
  const now = new Date();
  const todayKey = formatAppTime(now, "yyyy-MM-dd");
  const { appointments: upcoming } = await callerContextForPhone(practiceId, patientPhone, {
    since: new Date(now.getTime() - 3 * 3_600_000),
  });
  const today = upcoming.filter((a) => formatAppTime(new Date(a.startsAt), "yyyy-MM-dd") === todayKey);
  const appt = input.appointmentId
    ? today.find((a) => a.appointmentId === input.appointmentId)
    : today.length === 1
      ? today[0]
      : undefined;
  if (!appt) {
    return {
      ok: false,
      error:
        today.length > 1
          ? `Pe acest număr sunt ${today.length} programări azi: întreabă la care întârzie și trimite appointmentId.`
          : "Nu există nicio programare azi pe acest număr. Întreabă dacă programarea este pe alt nume sau alt număr; dacă nu o găsești, lasă un mesaj cu kind altele.",
    };
  }
  const practice = await db1.query.practices.findFirst({
    where: eq(practices.id, practiceId),
    columns: { settings: true },
  });
  const { say, overTolerance } = lateLine(input.minutesLate, lateToleranceMinutes(practice?.settings));
  await createSystemTask({
    practiceId,
    assigneeRole: "assistant",
    source: "reception_handoff",
    detail: {
      kind: "late",
      channel: "voice",
      conversationId,
      patientPhone: contact,
      minutesLate: input.minutesLate,
      appointmentId: appt.appointmentId,
      startsAtLocal: appt.startsAtLocal,
      physicianName: appt.physicianName,
      patientName: appt.patientName ?? null,
      reason: input.reason,
      details: input.details ?? null,
      urgent: overTolerance,
    },
  });
  return { ok: true, say };
}

/** Why a someone-else booking cannot be staged yet, or null. */
export function forOtherProblem(
  forOther: { relation: string; dateOfBirth?: string },
  previousPhone: string | undefined,
  now: Date = new Date(),
): string | null {
  if (previousPhone) {
    // previousPhone MOVES a record to the calling number — never for a third party.
    return "Pentru altă persoană nu se folosește numărul vechi. Dacă pacientul are alt număr de telefon, lăsați un mesaj cabinetului (take_message).";
  }
  if (forOther.relation === "copil" && !forOther.dateOfBirth) {
    return "Cereți data nașterii copilului (zi, lună, an) și trimiteți-o în forOther.dateOfBirth.";
  }
  if (forOther.dateOfBirth) {
    const born = new Date(`${forOther.dateOfBirth}T00:00:00Z`);
    if (Number.isNaN(born.getTime()) || born > now || born.getUTCFullYear() < 1900) {
      return "Data nașterii nu este validă. Cereți-o din nou.";
    }
  }
  return null;
}

/** The address given for the booking being committed, if it was this one. */
export function emailFor(
  given: BookingEmail | null | undefined,
  stagedId: string,
): string | undefined {
  return given && given.stagedId === stagedId ? given.email : undefined;
}

/** The patient details for a someone-else booking being committed. */
export function dependentFor(
  details: ProxyDetails | null | undefined,
  stagedId: string,
  callerPhone: string,
): BookingDependent | undefined {
  if (!details || details.stagedId !== stagedId) return undefined;
  const minor = isMinorOn(details.dateOfBirth ?? null);
  return {
    ...(details.dateOfBirth ? { dateOfBirth: details.dateOfBirth } : {}),
    // The caller is the guardian only when they are the parent of a minor.
    guardian:
      minor && details.relation === "copil"
        ? { name: details.callerName ?? null, relation: "părinte", phone: callerPhone }
        : null,
  };
}

async function executeTool(
  practiceId: string,
  patientPhone: string,
  sessionId: string | null,
  channel: "whatsapp" | "phone_ai",
  name: string,
  rawInput: unknown,
  hooks: AgentDeps = {},
): Promise<unknown> {
  const ctx = systemPracticeContext(practiceId);
  switch (name) {
    case "list_doctors": {
      const input = parseOrThrow(listProvidersInput, rawInput);
      return listProviders({ practiceId, specialty: input.specialty });
    }
    case "check_availability": {
      const input = parseOrThrow(listSlotsInput, rawInput);
      const from = input.from ? new Date(input.from) : new Date();
      if (Number.isNaN(from.getTime())) throw new ToolInputError("from invalid");
      const days = input.days ?? DEFAULT_SEARCH_DAYS;
      const to = new Date(from.getTime() + days * 86_400_000);
      const slots = await listSlots({
        practiceId,
        visitTypeId: input.visitTypeId,
        physicianId: input.physicianId,
        from,
        to,
      });
      return {
        // `local` beside each ISO stamp: the ISO goes back INTO tools
        // (stage_booking), the local form is what the patient hears — the
        // model must never do the UTC→Bucharest arithmetic itself.
        slots: slots.slice(0, SLOT_LIMIT).map((s) => ({
          ...s,
          local: formatWhen(s.startsAt),
        })),
        totalInWindow: slots.length,
      };
    }
    case "stage_booking": {
      const input = parseOrThrow(stageBookingInput, rawInput);
      // Resolve the human-readable names HERE so the read-back sentence is
      // built from our data, not from whatever the model chose to call the
      // doctor — the patient must be agreeing to something true.
      const [doc] = await db1
        .select({ name: members.displayName })
        .from(members)
        .where(and(eq(members.id, input.physicianId), eq(members.practiceId, practiceId)))
        .limit(1);
      const [vt] = await db1
        .select({ name: visitTypes.name })
        .from(visitTypes)
        .where(and(eq(visitTypes.id, input.visitTypeId), eq(visitTypes.practiceId, practiceId)))
        .limit(1);
      if (!doc || !vt) return { ok: false, error: "Medic sau tip de consultație inexistent." };
      const contact = channel === "phone_ai" ? parseBookingEmail(input.email) : { email: null };
      if ("error" in contact) return { ok: false, error: contact.error };
      const forOther = input.forOther;
      if (forOther) {
        const problem = forOtherProblem(forOther, input.previousPhone);
        if (problem) return { ok: false, error: problem };
      }
      let linkPatientId: string | undefined;
      if (input.previousPhone) {
        const verified = await verifyReturningPatient(practiceId, {
          name: input.patientName,
          previousPhone: input.previousPhone,
          birthYear: input.birthYear,
        });
        if (!verified.ok) {
          if (verified.similar.length > 0 && hooks.conversationId) {
            await setUnverifiedClaim(practiceId, hooks.conversationId, verified.similar);
          }
          return { ok: false, error: verified.error };
        }
        linkPatientId = verified.patientId;
      }
      // A claim that failed verification earlier in this conversation: the
      // new record is flagged against the records it pointed at (D2.4).
      const unverified =
        !linkPatientId && !forOther && hooks.conversationId
          ? ((await loadConversation(practiceId, hooks.conversationId))?.state.unverifiedClaim ?? [])
          : [];
      const staged = await stageAction({
        practiceId,
        sessionId,
        patientPhone,
        kind: "booking",
        // Identity-minimized: the OLD number and birth year served their
        // purpose at verification and must not land in a tier1 payload.
        payload: {
          visitTypeId: input.visitTypeId,
          physicianId: input.physicianId,
          startsAt: input.startsAt,
          patientName: input.patientName,
          ...(linkPatientId ? { linkPatientId } : {}),
          ...(forOther ? { forOther: true as const } : {}),
          ...(unverified.length > 0 ? { possibleDuplicateOf: unverified } : {}),
        },
        summary: bookingSummary({
          patientName: input.patientName,
          visitTypeName: vt.name,
          physicianName: doc.name,
          startsAt: input.startsAt,
          forOther: Boolean(forOther),
        }),
      });
      // Who the patient is stays in the tier2 conversation until the commit:
      // the address too, never the tier1 payload.
      const stagedId = (staged as { stagedId?: string }).stagedId;
      if (stagedId && hooks.conversationId) {
        await setBookingEmail(
          practiceId,
          hooks.conversationId,
          contact.email ? { stagedId, email: contact.email } : null,
        );
        await setProxyDetails(
          practiceId,
          hooks.conversationId,
          forOther
            ? {
                stagedId,
                relation: forOther.relation,
                ...(forOther.dateOfBirth ? { dateOfBirth: forOther.dateOfBirth } : {}),
                ...(forOther.callerName ? { callerName: forOther.callerName } : {}),
              }
            : null,
        );
      }
      return staged;
    }
    case "stage_reschedule": {
      const input = parseOrThrow(stageRescheduleInput, rawInput);
      if (!(await ownsAppointment(practiceId, patientPhone, input.appointmentId))) {
        return NOT_YOUR_APPOINTMENT;
      }
      const [appt] = await db1
        .select({ startsAt: appointments.startsAt })
        .from(appointments)
        .where(eq(appointments.id, input.appointmentId))
        .limit(1);
      if (!appt) return NOT_YOUR_APPOINTMENT;
      const minHours = await minHoursBeforeFor(practiceId);
      if (appt.startsAt.getTime() - Date.now() < minHours * 3_600_000) {
        return tooCloseError(minHours, channel);
      }
      return stageAction({
        practiceId,
        sessionId,
        patientPhone,
        kind: "reschedule",
        payload: input,
        summary: rescheduleSummary({
          oldStartsAt: appt.startsAt.toISOString(),
          startsAt: input.startsAt,
        }),
      });
    }
    case "stage_cancellation": {
      const input = parseOrThrow(stageCancellationInput, rawInput);
      if (!(await ownsAppointment(practiceId, patientPhone, input.appointmentId))) {
        return NOT_YOUR_APPOINTMENT;
      }
      const [appt] = await db1
        .select({ startsAt: appointments.startsAt, physicianName: members.displayName })
        .from(appointments)
        .innerJoin(members, eq(members.id, appointments.physicianId))
        .where(eq(appointments.id, input.appointmentId))
        .limit(1);
      if (!appt) return NOT_YOUR_APPOINTMENT;
      const minHours = await minHoursBeforeFor(practiceId);
      if (appt.startsAt.getTime() - Date.now() < minHours * 3_600_000) {
        return tooCloseError(minHours, channel);
      }
      return stageAction({
        practiceId,
        sessionId,
        patientPhone,
        kind: "cancellation",
        payload: input,
        summary: cancellationSummary({
          physicianName: appt.physicianName,
          startsAt: appt.startsAt.toISOString(),
        }),
      });
    }
    case "commit_action": {
      const input = parseOrThrow(commitInput, rawInput);
      const state = hooks.conversationId
        ? (await loadConversation(practiceId, hooks.conversationId))?.state
        : undefined;
      const result = await commitStagedAction({
        ctx,
        patientPhone,
        stagedId: input.stagedId,
        patientConfirmed: input.patientConfirmed,
        channel,
        dependent: dependentFor(state?.proxyDetails, input.stagedId, patientPhone),
        patientEmail: emailFor(state?.bookingEmail, input.stagedId),
        email: hooks.mailbox,
      });
      if (sendsBookingConfirmation(result) && result.ok && result.appointmentId && !hooks.testMode) {
        await trackServer("booking_completed", {
          practiceId,
          appointmentId: result.appointmentId,
          channel: "whatsapp",
        });
        // Deterministic confirmation with the intake placeholder (TASK-052)
        // — best-effort, never unwinds the booking.
        try {
          await sendBookingConfirmation({
            practiceId,
            appointmentId: result.appointmentId,
            patientPhone,
          });
        } catch (err) {
          console.error(
            `[reception] booking confirmation failed for ${result.appointmentId}:`,
            err instanceof Error ? err.message : err,
          );
        }
      }
      // The confirmation e-mail left (ticket #69), or the address dictated was
      // not recorded and Recepția confirms it (#76): the model says so, in the
      // same words as the code-decided path (confirmedReply).
      const emailLine = !result.ok
        ? null
        : result.confirmationEmailed
          ? CONFIRMATION_EMAILED_RO
          : result.emailToConfirm
            ? EMAIL_TO_CONFIRM_RO
            : null;
      const told = emailLine
        ? {
            ...result,
            confirmationEmail: `După ce spui că programarea e făcută, spune EXACT: «${emailLine}»`,
          }
        : result;
      if (result.ok && result.kind === "booking" && result.appointmentId && channel === "phone_ai" && hooks.conversationId) {
        const formLine = await openFormStep(
          {
            practiceId,
            conversationId: hooks.conversationId,
            appointmentId: result.appointmentId,
            patientCreated: result.patientCreated === true,
            missingEmail: { callerPhone: patientPhone, dictatedEmail: emailFor(state?.bookingEmail, input.stagedId) },
          },
          hooks,
        );
        if (formLine) {
          return {
            ...told,
            formStep: `Pacient nou: după ce spui că programarea e făcută, spune EXACT: «${formLine}»`,
          };
        }
      }
      return told;
    }
    case "set_form_delivery": {
      const step = hooks.conversationId
        ? (await loadConversation(practiceId, hooks.conversationId))?.state.formStep
        : null;
      if (!step || !hooks.conversationId) {
        return { ok: false, error: "Nu există nicio etapă de formular în curs." };
      }
      const input = parseOrThrow(formDeliveryInput, rawInput);
      if (input.channel === "email" && !step.email) {
        return { ok: false, error: "Formularul nu pleacă pe email în acest apel. Folosiți in_office." };
      }
      const say = await finishFormStep(practiceId, hooks.conversationId, step, input);
      return { ok: true, channel: input.channel, say };
    }
    case "get_clinic_info": {
      return getCabinetInfo(practiceId);
    }
    case "take_message": {
      const input = parseOrThrow(takeMessageInput, rawInput);
      const contact = (input.contactPhone && toE164(input.contactPhone)) || patientPhone;
      if (input.kind === "intarziere") {
        return announceLate(practiceId, patientPhone, contact, input, hooks.conversationId ?? null);
      }
      await createSystemTask({
        practiceId,
        assigneeRole: "assistant",
        source: "reception_handoff",
        detail: {
          kind: input.kind === "reclamatie" ? "complaint" : "message",
          topic: MESSAGE_TOPIC_RO[input.kind] ?? null,
          channel: "voice",
          conversationId: hooks.conversationId ?? null,
          patientPhone: contact,
          reason: input.reason,
          details: input.details ?? null,
          urgent: input.urgent ?? false,
        },
      });
      if (sessionId) await stampSessionOutcome({ sessionId, outcome: "escalated_human" });
      return { ok: true, say: input.kind === "reclamatie" ? COMPLAINT_LINE : MESSAGE_LINE };
    }
    case "transfer_to_human": {
      const input = parseOrThrow(transferInput, rawInput);
      const offer = "Spune pe scurt că legătura nu se poate face acum și oferă să lași un mesaj (take_message).";
      if (isDemo()) return { ok: false, reason: "În demonstrație nu există transfer la un om.", instruction: offer };
      const open = await practiceOpenNow(practiceId).catch(() => true);
      if (!open) return { ok: false, reason: "Cabinetul este acum în afara programului.", instruction: offer };
      const [tel] = await db1
        .select({ transferPhone: cabinetTelephony.transferPhone })
        .from(cabinetTelephony)
        .where(eq(cabinetTelephony.practiceId, practiceId))
        .limit(1);
      const twilioReady = Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN);
      if (!hooks.testMode && (!tel?.transferPhone || !twilioReady)) {
        return { ok: false, reason: "Cabinetul nu are configurat un număr pentru transfer.", instruction: offer };
      }
      return { ok: true, transfer: true, to: tel?.transferPhone ?? "(test: niciun număr)", summary: input.summary };
    }
    default:
      throw new ToolInputError(`unknown tool: ${name}`);
  }
}

// Everything the agent may freely speak (brief §4.3) — all tier1, non-PHI:
// where the cabinet is, when it is open, who works there. No patient data.
async function getCabinetInfo(practiceId: string): Promise<unknown> {
  const [practice] = await db1
    .select({
      name: practices.name,
      specialty: practices.specialty,
      addressLine: practices.addressLine,
      city: practices.city,
      county: practices.county,
      contactPhone: practices.contactPhone,
      settings: practices.settings,
    })
    .from(practices)
    .where(eq(practices.id, practiceId))
    .limit(1);
  if (!practice) return { ok: false, error: "Cabinet inexistent." };

  const staff = await db1
    .select({
      id: members.id,
      name: members.displayName,
      specialty: members.specialty,
      weekday: memberAvailability.weekday,
      startTime: memberAvailability.startTime,
      endTime: memberAvailability.endTime,
    })
    .from(members)
    .leftJoin(
      memberAvailability,
      eq(memberAvailability.memberId, members.id),
    )
    .where(and(eq(members.practiceId, practiceId), eq(members.role, "physician")));

  // Collapse the availability rows into one schedule per doctor.
  const byDoctor = new Map<
    string,
    { name: string; specialty: string | null; hours: string[] }
  >();
  for (const row of staff) {
    const entry = byDoctor.get(row.id) ?? {
      name: row.name,
      specialty: row.specialty,
      hours: [],
    };
    if (row.weekday !== null && row.startTime && row.endTime) {
      entry.hours.push(
        `${WEEKDAYS_RO[row.weekday] ?? row.weekday} ${row.startTime.slice(0, 5)}–${row.endTime.slice(0, 5)}`,
      );
    }
    byDoctor.set(row.id, entry);
  }

  const settings = practice.settings as {
    prepInstructions?: unknown;
    priceList?: unknown;
    voicePriceDisclosure?: unknown;
  } | null;
  const prep = settings?.prepInstructions;

  // Prices are spoken ONLY when the practice opted in (voicePriceDisclosure).
  // With disclosure off — or no list configured — the agent gets an explicit
  // instruction instead of silence, so it offers a human rather than
  // improvising a number.
  const priceList = Array.isArray(settings?.priceList)
    ? settings.priceList
        .filter(
          (p): p is { label: string; amountRON: number } =>
            typeof p === "object" &&
            p !== null &&
            typeof (p as { label?: unknown }).label === "string" &&
            typeof (p as { amountRON?: unknown }).amountRON === "number",
        )
        .map((p) => ({ label: p.label, amountRON: p.amountRON }))
    : [];
  const disclosePrices = settings?.voicePriceDisclosure === true;

  return {
    name: practice.name,
    specialty: practice.specialty,
    address: [practice.addressLine, practice.city, practice.county]
      .filter(Boolean)
      .join(", "),
    phone: practice.contactPhone,
    doctors: [...byDoctor.values()],
    prepInstructions: typeof prep === "string" ? prep : null,
    prices:
      disclosePrices && priceList.length > 0
        ? priceList
        : "Prețurile nu se comunică prin asistent. La întrebări despre prețuri, spuneți că un coleg de la recepție le poate comunica și oferiți handoff.",
  };
}

// member_availability.weekday is MONDAY-BASED: slots.ts builds it as
// `extract(isodow) - 1`, so 0=luni … 6=duminică. This list was Sunday-first,
// which shifted every doctor's schedule by a day when the agent read it out —
// a cabinet open luni–vineri was announced as duminică–joi.
const WEEKDAYS_RO = [
  "luni",
  "marți",
  "miercuri",
  "joi",
  "vineri",
  "sâmbătă",
  "duminică",
];

function parseOrThrow<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new ToolInputError(z.prettifyError(parsed.error));
  return parsed.data;
}

// Thread → Anthropic messages: patient=user, agent=assistant, capped, and
// trimmed so the sequence starts with a user turn (API requirement).
function toModelMessages(
  messages: ConversationMessage[],
): Anthropic.MessageParam[] {
  const mapped = messages
    .filter((m) => m.role === "patient" || m.role === "agent")
    .slice(-HISTORY_LIMIT)
    .map<Anthropic.MessageParam>((m) => ({
      role: m.role === "patient" ? "user" : "assistant",
      content: m.body,
    }));
  const firstUser = mapped.findIndex((m) => m.role === "user");
  return firstUser === -1 ? [] : mapped.slice(firstUser);
}

// A reply may only ANNOUNCE a completed calendar action in the same turn a
// commit actually happened. Haiku demonstrably fabricates otherwise — in live
// call CA…f07e it invented slots, staged nothing, and told the patient
// "programarea ta a fost confirmată ✅" with zero writes. The prompt already
// forbids this; the guard makes the forbidden reply UNSENDABLE. Matches are
// completion claims only ("a fost confirmată", "am creat programarea") — not
// forward-looking talk ("vă pot programa") — so ordinary conversation passes.
export function claimsCompletedAction(text: string): boolean {
  const t = text.toLowerCase();
  return (
    // "programarea (ta/dumneavoastră) a fost / este confirmată|creată|…" —
    // up to 30 chars of possessives/qualifiers between the noun and verb;
    // the live 2026-07-28 call slipped through on "programarea TA este
    // confirmată" when only "a fost" was matched.
    /programarea[^.!?]{0,30}(a\s+fost|este)\s+(confirmat|creat|efectuat|realizat|finalizat|anulat|mutat|rezervat|gata)/.test(t) ||
    /(v-am|te-am|ți-am|tiam|team)\s*programat/.test(t) ||
    /am\s+(creat|confirmat|f[ăa]cut|finalizat|anulat|mutat|rezervat)\s+programarea/.test(t) ||
    t.includes("✅")
  );
}

type TurnOutcome =
  | { kind: "reply"; text: string }
  | { kind: "handoff"; reason: string }
  | { kind: "end_call"; text: string }
  | { kind: "transfer"; to: string; summary: string }
  | { kind: "low_confidence"; why: string };

// `mutated` — a side-effecting tool (book/reschedule/cancel) SUCCEEDED
// during the turn. A mutated turn must never be replayed on the Sonnet
// tier (phase-3 review: the retry would re-book from the same history).
type TurnResult = {
  outcome: TurnOutcome;
  mutated: boolean;
  /** Last stage_* result of this turn — persisted on the thread afterwards. */
  staged: { id: string; summary: string } | null;
};

// Only commit_action reaches the calendar; stage_* are side-effect-free by
// construction, so a retried turn may safely re-stage but never re-commit.
const MUTATING_TOOLS = new Set(["commit_action"]);

async function runTurn(
  task: "chat" | "chat_escalated",
  input: {
    practiceId: string;
    patientPhone: string;
    sessionId: string | null;
    channel: "whatsapp" | "phone_ai";
    system: string;
    history: Anthropic.MessageParam[];
    /** A staged action was already waiting when the turn started. */
    hasPending?: boolean;
  },
  runClaudeFn: typeof runClaude,
  hooks: AgentDeps = {},
): Promise<TurnResult> {
  const messages: Anthropic.MessageParam[] = [...input.history];
  // Tools run in THIS turn, for the reply guards (replyGuards.ts).
  const calledTools = new Set<string>();
  let corrected = false;
  let invalidInputs = 0;
  let mutated = false;
  let staged: { id: string; summary: string } | null = null;

  for (let step = 0; step < MAX_STEPS; step++) {
    const llmStarted = Date.now();
    const response = await runClaudeFn({
      task,
      source: "patient_direct",
      practiceId: input.practiceId,
      system: input.system,
      messages,
      tools: input.channel === "phone_ai" ? [...TOOLS, ...VOICE_TOOLS] : TOOLS,
      maxTokens: 1024,
      // The configured reception model replaces the default tier for the
      // first attempt only; the escalation stays on the Sonnet tier.
      model: task === "chat" ? hooks.config?.model : undefined,
    });

    const toolUses = response.content.filter(
      (b): b is Anthropic.ToolUseBlock => b.type === "tool_use",
    );
    emit(hooks, {
      type: "llm",
      task,
      model: response.model ?? "",
      ms: Date.now() - llmStarted,
      inputTokens: response.usage?.input_tokens ?? 0,
      outputTokens: response.usage?.output_tokens ?? 0,
      stopReason: response.stop_reason ?? null,
      text: response.content
        .filter((b): b is Anthropic.TextBlock => b.type === "text")
        .map((b) => b.text)
        .join(""),
    });
    if (toolUses.length === 0) {
      const text = response.content
        .filter((b): b is Anthropic.TextBlock => b.type === "text")
        .map((b) => b.text)
        .join("")
        .trim();
      if (text && !mutated && claimsCompletedAction(text)) {
        // The model announced a booking it never made. Refuse the reply —
        // low_confidence sends the turn to Sonnet once, and a second offense
        // falls through to the deterministic fallback/handoff.
        console.error(
          `[reception] refused fabricated success claim (task=${task}, practice=${input.practiceId})`,
        );
        emit(hooks, { type: "guard", guard: "claims_without_commit", detail: text });
        return {
          outcome: { kind: "low_confidence", why: "success claim without mutation" },
          mutated,
          staged,
        };
      }
      const problem = text
        ? replyProblem(text, { calledTools, hasPending: Boolean(input.hasPending) || staged !== null })
        : null;
      if (problem) {
        emit(hooks, { type: "guard", guard: problem.guard, detail: text });
        console.warn(`[reception] reply guard ${problem.guard} (task=${task}, practice=${input.practiceId})`);
        if (!corrected) {
          // One correction inside the turn: the model sees what it said and
          // why it may not say it, and tries again (usually with the tool).
          corrected = true;
          messages.push({ role: "assistant", content: response.content });
          messages.push({ role: "user", content: `[Mesaj de sistem, nu de la pacient] ${problem.correction}` });
          continue;
        }
        if (!mutated) {
          return { outcome: { kind: "low_confidence", why: problem.guard }, mutated, staged };
        }
      }
      if (text && input.channel === "phone_ai" && usesInformalAddress(text)) {
        // "tu" instead of "dumneavoastră": retry once on the stronger model;
        // if that one slips too, speak it rather than fail the turn.
        emit(hooks, { type: "guard", guard: "informal_address", detail: text });
        if (task === "chat" && !mutated) {
          return { outcome: { kind: "low_confidence", why: "informal address" }, mutated, staged };
        }
      }
      return {
        outcome: text
          ? { kind: "reply", text }
          : { kind: "low_confidence", why: "empty reply" },
        mutated,
        staged,
      };
    }

    const handoffCall = toolUses.find((t) => t.name === "handoff");
    if (handoffCall) {
      const parsed = handoffInput.safeParse(handoffCall.input);
      return {
        outcome: {
          kind: "handoff",
          reason: parsed.success ? parsed.data.reason : "nespecificat",
        },
        mutated,
        staged,
      };
    }

    // Names only — inputs can carry patient details.
    console.log(
      `[reception] turn tools: ${toolUses.map((t) => t.name).join(",")} (practice=${input.practiceId})`,
    );
    const results: Anthropic.ToolResultBlockParam[] = [];
    const spokenWithTools = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("")
      .trim();
    let transfer: { to: string; summary: string } | null = null;
    const endCall = toolUses.some((t) => t.name === "end_call");
    for (const call of toolUses) {
      if (call.name === "end_call") {
        emit(hooks, { type: "tool", name: "end_call", input: call.input, result: { ok: true }, ms: 0 });
        results.push({ type: "tool_result", tool_use_id: call.id, content: JSON.stringify({ ok: true }) });
        continue;
      }
      const toolStarted = Date.now();
      try {
        const result = await executeTool(
          input.practiceId,
          input.patientPhone,
          input.sessionId ?? null,
          input.channel,
          call.name,
          call.input,
          hooks,
        );
        emit(hooks, { type: "tool", name: call.name, input: call.input, result, ms: Date.now() - toolStarted });
        calledTools.add(call.name);
        if (
          MUTATING_TOOLS.has(call.name) &&
          (result as { ok?: boolean } | null)?.ok === true
        ) {
          mutated = true;
          staged = null; // committed — nothing pending any more
        }
        const asTransfer = result as { transfer?: boolean; to?: string; summary?: string } | null;
        if (call.name === "transfer_to_human" && asTransfer?.transfer && asTransfer.to) {
          transfer = { to: asTransfer.to, summary: asTransfer.summary ?? "" };
        }
        const asStaged = result as { stagedId?: string; summary?: string } | null;
        if (asStaged?.stagedId && asStaged.summary) {
          staged = { id: asStaged.stagedId, summary: asStaged.summary };
        }
        results.push({
          type: "tool_result",
          tool_use_id: call.id,
          content: JSON.stringify(result),
        });
      } catch (err) {
        if (!(err instanceof ToolInputError)) throw err;
        emit(hooks, {
          type: "tool",
          name: call.name,
          input: call.input,
          error: err.message,
          ms: Date.now() - toolStarted,
        });
        emit(hooks, { type: "guard", guard: "invalid_tool_input", detail: err.message });
        invalidInputs++;
        if (invalidInputs >= 2) {
          return {
            outcome: { kind: "low_confidence", why: "repeated invalid tool input" },
            mutated,
            staged,
          };
        }
        results.push({
          type: "tool_result",
          tool_use_id: call.id,
          content: `Parametri invalizi: ${err.message}`,
          is_error: true,
        });
      }
    }
    if (transfer) {
      return { outcome: { kind: "transfer", ...transfer }, mutated, staged };
    }
    if (endCall) {
      return { outcome: { kind: "end_call", text: spokenWithTools }, mutated, staged };
    }
    messages.push(
      { role: "assistant", content: response.content },
      { role: "user", content: results },
    );
  }
  emit(hooks, { type: "guard", guard: "loop_exhausted" });
  return { outcome: { kind: "low_confidence", why: "tool loop exhausted" }, mutated, staged };
}

// Run one agent turn for a thread whose latest message is an unanswered
// patient message. Returns the reply to send (already persisted to the
// thread), or null when the bot must stay silent (frozen/handed-off thread).
// ---------------------------------------------------------------------------
// Deterministic confirmation (Invariant #3, the commit half).
//
// When a staged action is pending on the thread and the patient's next
// message is an explicit yes or no, CODE decides — the model is not
// consulted. This is what makes the read-back → "da" → commit loop
// mechanical: the exact summary the patient heard is the exact action
// committed, and a model that mishandles confirmation (live call 2026-07-28:
// four "da"/"confirm" in a row, four re-stagings) cannot affect it.
// Ambiguous replies fall through to the model, which gets the pending action
// injected into its system prompt instead.
// ---------------------------------------------------------------------------
export async function handleConfirmationReply(input: {
  practiceId: string;
  conversationId: string;
  patientPhone: string;
  body: string;
}, hooks: ReceptionHooks & { declineLine?: string } = {}): Promise<string | null> {
  const conversation = await loadConversation(
    input.practiceId,
    input.conversationId,
  );
  const pending = conversation?.state.pendingStaged;
  if (!conversation || !pending || conversation.state.botFrozen) return null;

  const intent = classifyReconfirmReply(input.body);
  if (intent === "unclear") return null; // the model handles rephrasings
  emit(hooks, { type: "guard", guard: "confirm_deterministic", detail: intent });

  if (intent === "decline") {
    await setPendingStaged(input.practiceId, input.conversationId, null);
    return hooks.declineLine ?? RECEPTION_DECLINE_RO;
  }

  const commitStarted = Date.now();
  const result = await commitStagedAction({
    ctx: systemPracticeContext(input.practiceId),
    patientPhone: input.patientPhone,
    stagedId: pending.id,
    patientConfirmed: true,
    channel: conversation.channel === "voice" ? "phone_ai" : "whatsapp",
    dependent: dependentFor(conversation.state.proxyDetails, pending.id, input.patientPhone),
    patientEmail: emailFor(conversation.state.bookingEmail, pending.id),
    email: hooks.mailbox,
  });
  emit(hooks, {
    type: "tool",
    name: "commit_action",
    input: { stagedId: pending.id, decidedBy: "code" },
    result,
    ms: Date.now() - commitStarted,
  });
  if (result.ok) {
    await recordCommitted(input.practiceId, input.conversationId, result.summary);
  } else {
    await setPendingStaged(input.practiceId, input.conversationId, null);
  }
  if (!result.ok) {
    // Expired or already used — say so honestly; the next model turn will
    // re-stage from scratch with the pending context gone.
    return `Îmi pare rău, ${result.error} Reluăm: ce zi și ce oră vă convin?`;
  }

  // The WhatsApp confirmation with the intake link is a BOOKING artefact —
  // sending it after a cancellation would tell the patient the opposite of
  // what just happened.
  if (sendsBookingConfirmation(result) && result.ok && result.appointmentId && !hooks.testMode) {
    await trackServer("booking_completed", {
      practiceId: input.practiceId,
      appointmentId: result.appointmentId,
      channel: "whatsapp",
    });
    try {
      await sendBookingConfirmation({
        practiceId: input.practiceId,
        appointmentId: result.appointmentId,
        patientPhone: input.patientPhone,
      });
    } catch (err) {
      console.error(
        `[reception] booking confirmation failed for ${result.appointmentId}:`,
        err instanceof Error ? err.message : err,
      );
    }
  }
  // A new patient's phone booking goes straight on to the form step; a phone
  // booking that leaves the Fișă without an email, to «Lipsește emailul».
  const followUp =
    result.kind === "booking" && result.appointmentId && conversation.channel === "voice"
      ? await openFormStep(
          {
            practiceId: input.practiceId,
            conversationId: input.conversationId,
            appointmentId: result.appointmentId,
            patientCreated: result.patientCreated === true,
            missingEmail: {
              callerPhone: input.patientPhone,
              dictatedEmail: emailFor(conversation.state.bookingEmail, pending.id),
            },
          },
          hooks,
        )
      : null;
  return confirmedReply(result.summary, {
    emailed: result.confirmationEmailed === true,
    emailToConfirm: result.emailToConfirm === true,
    followUp,
  });
}

/** Said after a booking whose confirmation e-mail left (ticket #69). */
export const CONFIRMATION_EMAILED_RO = "Primiți confirmarea pe email.";

/** Said after a booking whose dictated address was not recorded on the Fișă (#76). */
export const EMAIL_TO_CONFIRM_RO = "Colegii de la recepție vă vor confirma adresa de email.";

/**
 * The spoken/written line after a committed action: the summary without its
 * trailing question. The e-mail promise is made only when the booking funnel
 * actually sent the confirmation (bookings only; never for Venit direct, on
 * the demo, in the reception test cabinet, nor for a Pacient with no e-mail).
 */
export function confirmedReply(
  summary: string,
  opts: { emailed: boolean; emailToConfirm?: boolean; followUp?: string | null },
): string {
  // The read-back templates end "…{when}. Confirmați?": drop the question AND
  // the full stop before it, or the line reads "…09:30.. Vă mai pot…".
  const what = summary
    .replace(/\s*(Confirmați|Sunteți sigur)\?$/u, "")
    .trim()
    .replace(/[.\s]+$/u, "");
  const emailed = opts.emailed
    ? ` ${CONFIRMATION_EMAILED_RO}`
    : opts.emailToConfirm
      ? ` ${EMAIL_TO_CONFIRM_RO}`
      : "";
  // Say what was DONE, in the past tense, not the read-back again.
  const done = what.startsWith("Deci: pentru ")
    ? `Gata, am făcut programarea pentru ${what.slice("Deci: pentru ".length)}`
    : what.startsWith("Deci: ")
    ? `Gata, v-am programat: ${what.slice("Deci: ".length)}`
    : what.startsWith("Mut ")
      ? `Gata, am mutat ${what.slice("Mut ".length)}`
      : what.startsWith("Anulez ")
        ? `Gata, am anulat ${what.slice("Anulez ".length)}`
        : `Gata. ${what}`;
  // The form step comes next and carries its own closing question.
  if (opts.followUp) return `${done}.${emailed} ${opts.followUp}`;
  return `${done}.${emailed} Vă mai pot ajuta cu ceva?`;
}

// Out-of-hours awareness (G11): "open" = some physician has an availability
// window covering the current Bucharest wall time. member_availability is the
// only hours model the practice has — good enough for the copy the agent
// speaks; slots stay the authority on what is bookable.
async function practiceOpenNow(practiceId: string): Promise<boolean> {
  const now = new Date();
  // ISO 1(Mon)..7(Sun) minus 1 = the table's 0(Mon)..6(Sun), the same
  // expression slots.ts uses. A `% 7` here would call Sunday "open" and
  // Friday "closed".
  const weekday = Number(formatAppTime(now, "i")) - 1;
  const clock = formatAppTime(now, "HH:mm:ss");
  const [row] = await db1
    .select({ count: sql<number>`count(*)::int` })
    .from(memberAvailability)
    .innerJoin(members, eq(members.id, memberAvailability.memberId))
    .where(
      and(
        eq(members.practiceId, practiceId),
        eq(memberAvailability.weekday, weekday),
        sql`${memberAvailability.startTime} <= ${clock}`,
        sql`${memberAvailability.endTime} > ${clock}`,
      ),
    );
  return (row?.count ?? 0) > 0;
}

/** Name + description of every tool the model can call, for display. */
export function receptionToolCatalog(): { name: string; description: string }[] {
  return TOOLS.map((t) => ({ name: t.name, description: t.description ?? "" }));
}

/**
 * Actions committed earlier in this call. A clear "da" commits in code
 * (handleConfirmationReply), so the model's history shows "Gata…" with no
 * commit_action behind it; P10 then made it deny the booking. This block is
 * the proof it needs.
 */
export function committedBlock(summaries: string[]): string {
  const lines = summaries.map((s) => `- ${s.replace(/\s*(Confirmați|Sunteți sigur)\?$/u, "").trim()}`);
  return `ACȚIUNI DEJA FINALIZATE ÎN ACEST APEL (commit_action a întors ok:true — sistemul le confirmă singur când pacientul spune „da”, de aceea apelul nu apare în istoric):\n${lines.join("\n")}\nSunt făcute și reale. Nu spune că nu s-au făcut, nu le pregăti din nou și nu cere iar confirmarea. Programările corespunzătoare din lista pacientului sunt cele făcute acum.`;
}

/**
 * The exact system prompt the model gets for one turn: the reception prompt
 * filled with this practice's visit types, physicians, the caller's identity
 * and upcoming appointments, opening hours, then the channel addendum and any
 * pending staged action. Exported so Configurare recepție can show it.
 */
export async function buildAgentSystemPrompt(args: {
  practiceId: string;
  practiceName: string;
  patientPhone: string;
  systemExtra?: string;
  pending: { id: string; summary: string } | null;
  /** Read-back summaries of actions already committed in this call. */
  committed?: string[];
  /** A phone call: the email is asked at the booking (ticket #76). */
  voice?: boolean;
  /** Voice: the new-patient form step is open. */
  formStep?: { whatsapp: boolean; email: boolean } | null;
  /** Configurare recepție: an edited reception template. */
  template?: string;
}): Promise<string> {
  const [types, providers, upcoming, openNow] = await Promise.all([
    db1
      .select({
        id: visitTypes.id,
        name: visitTypes.name,
        specialty: visitTypes.specialty,
        durationMin: visitTypes.durationMin,
      })
      .from(visitTypes)
      .where(
        and(eq(visitTypes.practiceId, args.practiceId), eq(visitTypes.active, true)),
      ),
    listProviders({ practiceId: args.practiceId }),
    callerContextForPhone(args.practiceId, args.patientPhone),
    practiceOpenNow(args.practiceId).catch(() => true),
  ]);

  const base = buildReceptionSystemPrompt({
    practiceName: args.practiceName,
    nowLocal: formatAppTime(new Date(), "EEEE, d MMMM yyyy, HH:mm"),
    visitTypes: types,
    providers,
    caller: upcoming.caller,
    sharedWith: upcoming.sharedWith,
    upcomingAppointments: upcoming.appointments,
    openNow,
  }, args.template);
  let system = `${base}\n\n${calendarBlock()}`;
  if (args.systemExtra) system += `\n\n${args.systemExtra}`;
  if (args.voice) system += `\n\n${bookingEmailBlock(upcoming.caller)}`;
  if (args.committed?.length) {
    system += `\n\n${committedBlock(args.committed)}`;
  }
  if (args.formStep) {
    system += `\n\n${formStepBlock(args.formStep)}`;
  }
  const pending = args.pending;
  if (pending) {
    // The stage → confirm → commit gate spans turns and tool results do not
    // survive turn boundaries, so the pending action rides in as context —
    // otherwise the model cannot know the stagedId when the "da" arrives and
    // loops on re-staging. A clear yes commits deterministically BEFORE the
    // model runs (handleConfirmationReply); this covers rephrasings.
    system += `\n\nACȚIUNE PREGĂTITĂ ÎN AȘTEPTARE (stagedId: ${pending.id}):\n"${pending.summary}"\nDacă pacientul tocmai a confirmat explicit, apelează commit_action cu acest stagedId. Dacă refuză, nu apela nimic și continuă conversația. NU pregăti aceeași acțiune a doua oară.`;
  }
  return system;
}

export async function runReceptionAgent(
  input: { practiceId: string; conversationId: string; sessionId?: string | null },
  deps: AgentDeps = {},
): Promise<string | null> {
  const runClaudeFn = deps.runClaudeFn ?? runClaude;
  const handoffLine = deps.config?.phrases.handoff ?? RECEPTION_HANDOFF_RO;
  const fallbackLine = deps.config?.phrases.fallback ?? RECEPTION_FALLBACK_RO;
  const handoffAfter = deps.config?.failedTurnsBeforeHandoff ?? 2;

  const conversation = await loadConversation(
    input.practiceId,
    input.conversationId,
  );
  if (!conversation) return null;
  if (conversation.state.botFrozen) return null; // triage/handoff owns it

  const [practice] = await db1
    .select({
      name: practices.name,
      // The name patients hear/read, when staff set one — see voiceAgent.ts.
      greetingName: cabinetTelephony.greetingName,
    })
    .from(practices)
    .leftJoin(cabinetTelephony, eq(cabinetTelephony.practiceId, practices.id))
    .where(eq(practices.id, input.practiceId));
  if (!practice) return null;

  // FR-016 disclosure BEFORE any model turn (phase-3 review): the first
  // reply of every thread is the deterministic transparency greeting and no
  // LLM sees the conversation until it has been delivered. This also covers
  // threads born from outbound reminders/confirmations — those contain
  // agent-role messages but no disclosure, so the flag, not message roles,
  // is the source of truth.
  if (!conversation.state.transparencySent) {
    const greeting = receptionGreeting(practice.greetingName ?? practice.name);
    const applied = await appendAgentMessage({
      practiceId: input.practiceId,
      conversationId: input.conversationId,
      body: greeting,
      stateDelta: { transparencySent: true },
    });
    return applied ? greeting : null;
  }

  const system = await buildAgentSystemPrompt({
    practiceId: input.practiceId,
    practiceName: practice.name,
    patientPhone: conversation.patientPhone,
    systemExtra: deps.systemExtra,
    pending: conversation.state.pendingStaged ?? null,
    committed: (conversation.state.committed ?? []).map((c) => c.summary),
    voice: conversation.channel === "voice",
    formStep: conversation.channel === "voice" ? (conversation.state.formStep ?? null) : null,
    template: deps.config?.basePrompt,
  });
  const history = toModelMessages(conversation.messages);
  if (history.length === 0) return null;
  emit(deps, { type: "system_prompt", text: system });

  const turnInput = {
    practiceId: input.practiceId,
    patientPhone: conversation.patientPhone,
    // Staged actions hang off the reception session, so the audit trail
    // links what was read back to what was committed.
    sessionId: input.sessionId ?? null,
    // Channel provenance: a voice conversation books as phone_ai, not
    // whatsapp — the appointment row records where it really came from.
    channel: (conversation.channel === "voice" ? "phone_ai" : "whatsapp") as
      | "whatsapp"
      | "phone_ai",
    system,
    history,
    hasPending: Boolean(conversation.state.pendingStaged),
  };

  let outcome: TurnOutcome;
  let turnStaged: { id: string; summary: string } | null = null;
  let turnMutated = false;
  try {
    const turnDeps: AgentDeps = { ...deps, conversationId: input.conversationId };
    const first = await runTurn("chat", turnInput, runClaudeFn, turnDeps);
    outcome = first.outcome;
    turnStaged = first.staged;
    turnMutated = first.mutated;
    if (outcome.kind === "low_confidence" && !first.mutated) {
      // FR-016: one Sonnet retry before giving up on the turn — but NEVER
      // after a successful mutation (phase-3 review): replaying the turn
      // from the same history would book/cancel a second time.
      emit(deps, { type: "guard", guard: "escalated_sonnet", detail: outcome.why });
      const second = await runTurn("chat_escalated", turnInput, runClaudeFn, turnDeps);
      outcome = second.outcome;
      turnStaged = second.staged ?? turnStaged;
      turnMutated = turnMutated || second.mutated;
    }
  } catch (err) {
    console.error(
      `[reception] agent turn failed for conversation ${input.conversationId}:`,
      err instanceof Error ? err.message : err,
    );
    outcome = { kind: "low_confidence", why: "agent error" };
  }

  // Thread-persist the staging state: a commit clears it, a new stage
  // replaces it. Best-effort — a failure here degrades to the model
  // re-staging next turn, which is the old behaviour, not a new break.
  try {
    if (turnMutated) {
      // The model committed the action that was pending (P10).
      const done = conversation.state.pendingStaged?.summary ?? turnStaged?.summary;
      if (done) await recordCommitted(input.practiceId, input.conversationId, done);
      else await setPendingStaged(input.practiceId, input.conversationId, null);
    } else if (turnStaged) {
      await setPendingStaged(input.practiceId, input.conversationId, turnStaged);
    }
  } catch (err) {
    console.error(
      "[reception] pendingStaged persist failed:",
      err instanceof Error ? err.message : err,
    );
  }

  if (outcome.kind === "end_call") {
    // The model's own goodbye, else a fixed one; then the relay hangs up
    // after it has finished playing.
    const goodbye = outcome.text || RECEPTION_GOODBYE_RO;
    const applied = await appendAgentMessage({
      practiceId: input.practiceId,
      conversationId: input.conversationId,
      body: goodbye,
      stateDelta: { failedTurns: 0 },
    });
    deps.onCallAction?.({ type: "hangup" });
    return applied ? goodbye : null;
  }

  if (outcome.kind === "transfer") {
    // Announce, remember what to whisper to the colleague, and let the relay
    // hand the call to Twilio once the line has been heard.
    const applied = await appendAgentMessage({
      practiceId: input.practiceId,
      conversationId: input.conversationId,
      body: RECEPTION_TRANSFER_RO,
      stateDelta: {
        failedTurns: 0,
        pendingTransfer: { to: outcome.to, summary: outcome.summary, at: new Date().toISOString() },
      },
    });
    if (input.sessionId) {
      await stampSessionOutcome({ sessionId: input.sessionId, outcome: "escalated_human" }).catch(() => undefined);
    }
    deps.onCallAction?.({ type: "transfer", to: outcome.to, summary: outcome.summary });
    return applied ? RECEPTION_TRANSFER_RO : null;
  }

  if (outcome.kind === "reply") {
    const applied = await appendAgentMessage({
      practiceId: input.practiceId,
      conversationId: input.conversationId,
      body: outcome.text,
      stateDelta: { failedTurns: 0 },
    });
    // A freeze landed mid-turn (e.g. a triage message on a parallel
    // delivery): the thread is no longer the bot's — stay silent.
    return applied ? outcome.text : null;
  }

  // Handoff task for the assistant dashboard (TASK-053) — created BEFORE
  // the freeze/reply, so a frozen thread can never exist without its task.
  // Best-effort beyond that: a task failure is logged loudly, not fatal.
  const createHandoffTask = async (reason: string) => {
    try {
      const { taskId } = await createSystemTask({
        practiceId: input.practiceId,
        assigneeRole: "assistant",
        source: "reception_handoff",
        detail: {
          conversationId: input.conversationId,
          patientPhone: conversation.patientPhone,
          reason,
          channel: conversation.channel,
        },
      });
      if (!deps.testMode) {
        await trackServer("handoff_created", {
          practiceId: input.practiceId,
          conversationId: input.conversationId,
          taskId,
        });
      }
      if (input.sessionId) {
        await stampSessionOutcome({
          sessionId: input.sessionId,
          outcome: "escalated_human",
        });
      }
    } catch (err) {
      console.error(
        `[reception] handoff task creation failed for conversation ${input.conversationId}:`,
        err instanceof Error ? err.message : err,
      );
    }
  };

  if (outcome.kind === "handoff") {
    emit(deps, { type: "guard", guard: "handoff", detail: outcome.reason });
    await createHandoffTask(outcome.reason);
    const applied = await appendAgentMessage({
      practiceId: input.practiceId,
      conversationId: input.conversationId,
      body: handoffLine,
      stateDelta: {
        botFrozen: true,
        handoff: { reason: outcome.reason, at: new Date().toISOString() },
      },
    });
    // On the phone a frozen thread means silence: end the call instead.
    deps.onCallAction?.({ type: "hangup" });
    return applied ? handoffLine : null;
  }

  // Failed turn (Haiku AND Sonnet): deterministic fallback; the SECOND
  // consecutive failure hands the thread to staff (US-009 edge case).
  const failedTurns = (conversation.state.failedTurns ?? 0) + 1;
  const handingOff = failedTurns >= handoffAfter;
  emit(deps, {
    type: "guard",
    guard: handingOff ? "handoff" : "fallback",
    detail: outcome.kind === "low_confidence" ? outcome.why : undefined,
  });
  if (handingOff) {
    await createHandoffTask(`nerezolvat după ${failedTurns} încercări eșuate`);
  }
  const reply = handingOff ? handoffLine : fallbackLine;
  const applied = await appendAgentMessage({
    practiceId: input.practiceId,
    conversationId: input.conversationId,
    body: reply,
    stateDelta: handingOff
      ? {
          botFrozen: true,
          handoff: {
            reason: `nerezolvat după ${failedTurns} încercări eșuate`,
            at: new Date().toISOString(),
          },
        }
      : { failedTurns },
  });
  if (handingOff) deps.onCallAction?.({ type: "hangup" });
  return applied ? reply : null;
}
