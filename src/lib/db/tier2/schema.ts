import {
  char,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

// Mirrors db/migrations/0010_tier2_core.sql. SQL migrations are the source
// of truth (SQL-first, applied by CI/psql — never drizzle push); this schema
// exists for typed queries. Access ONLY through the session context helper
// (src/lib/db/session.ts) — RLS on every table keys off the app.practice_id/
// app.member_id/app.member_role transaction variables.
export const tier2 = pgSchema("tier2");

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
};

// Practice-independent (no practice_id): visibility is derived through
// visits/consents linkage (tier2.patient_visible, enforced by RLS).
export const patients = tier2.table(
  "patients",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Name parts (0053). Nullable because reception stubs carry a single
    // spoken token; the staff form requires both. full_name is DERIVED from
    // them by a trigger whenever either is set — never write all three.
    firstName: varchar("first_name", { length: 120 }),
    familyName: varchar("family_name", { length: 120 }),
    fullName: varchar("full_name", { length: 255 }).notNull(),
    phone: varchar("phone", { length: 32 }),
    phoneHash: text("phone_hash").generatedAlwaysAs(
      sql`encode(sha256(phone::bytea), 'hex')`,
    ),
    email: varchar("email", { length: 255 }),
    cnp: char("cnp", { length: 13 }),
    dateOfBirth: date("date_of_birth"),
    clerkUserId: text("clerk_user_id").unique(),
    // Registering practice — part of the visibility rule and the anti-claim
    // guard; immutable after insert (DB trigger).
    createdByPracticeId: uuid("created_by_practice_id").notNull(),
    ...timestamps,
  },
  (t) => [index("patients_phone_hash_idx").on(t.phoneHash)],
);

export const consents = tier2.table(
  "consents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id, { onDelete: "cascade" }),
    practiceId: uuid("practice_id").notNull(),
    kind: varchar("kind", { length: 30 }).notNull(),
    grantedAt: timestamp("granted_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    method: varchar("method", { length: 20 }).notNull(),
    formTemplateVersionId: uuid("form_template_version_id"),
    ...timestamps,
  },
  (t) => [
    index("consents_patient_practice_idx").on(t.patientId, t.practiceId, t.kind),
    check(
      "consents_kind_check",
      sql`${t.kind} IN ('gdpr_contact','gdpr_health_data','audio_recording')`,
    ),
    check(
      "consents_method_check",
      sql`${t.method} IN ('portal','in_office','whatsapp')`,
    ),
  ],
);

export const visits = tier2.table(
  "visits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    practiceId: uuid("practice_id").notNull(),
    physicianId: uuid("physician_id").notNull(), // tier1.members.id — clinical scoping key
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id),
    appointmentId: uuid("appointment_id"), // tier1 ref, nullable for walk-ins
    noteTemplateVersionId: uuid("note_template_version_id").notNull(),
    status: varchar("status", { length: 20 }).notNull().default("in_progress"),
    // Pipeline failure flag (TASK-039): set with the visit left in
    // 'processing', so audio is preserved and the UI can offer the manual
    // path (PRD § Edge Cases — Scribe pipeline).
    processingError: text("processing_error"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    // Stamped ONCE when the pipeline flips to draft_ready — the stable FIFO
    // ordering/age key for the review queue (TASK-043); updated_at can't be
    // trusted for this (its trigger rewrites it on any update).
    draftReadyAt: timestamp("draft_ready_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    // Lets clinical children FK the full scoping tuple (integrity-checked
    // denormalization — see 0010).
    unique("visits_id_scope_unique").on(t.id, t.practiceId, t.physicianId),
    index("visits_practice_status_idx").on(t.practiceId, t.status),
    index("visits_physician_idx").on(t.practiceId, t.physicianId),
    index("visits_patient_idx").on(t.patientId),
    check(
      "visits_status_check",
      sql`${t.status} IN ('in_progress','ended','processing','draft_ready','confirmed','manual')`,
    ),
  ],
);

export const recordings = tier2.table(
  "recordings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    visitId: uuid("visit_id").notNull(),
    practiceId: uuid("practice_id").notNull(),
    physicianId: uuid("physician_id").notNull(),
    storagePath: text("storage_path").notNull(),
    durationSec: integer("duration_sec"),
    status: varchar("status", { length: 20 }).notNull().default("uploading"),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      columns: [t.visitId, t.practiceId, t.physicianId],
      foreignColumns: [visits.id, visits.practiceId, visits.physicianId],
    }).onDelete("cascade"),
    index("recordings_visit_idx").on(t.visitId),
    check(
      "recordings_status_check",
      sql`${t.status} IN ('uploading','uploaded','transcribing','transcribed','failed')`,
    ),
  ],
);

export const transcripts = tier2.table(
  "transcripts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    visitId: uuid("visit_id").notNull(),
    practiceId: uuid("practice_id").notNull(),
    physicianId: uuid("physician_id").notNull(),
    rawText: text("raw_text").notNull(),
    redactedText: text("redacted_text"), // the ONLY text that may reach Claude
    redactionMap: jsonb("redaction_map"), // never leaves tier2
    sttMeta: jsonb("stt_meta"),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      columns: [t.visitId, t.practiceId, t.physicianId],
      foreignColumns: [visits.id, visits.practiceId, visits.physicianId],
    }).onDelete("cascade"),
    // One transcript per visit — the STT webhook accumulates chunk callbacks
    // into this row (TASK-035); re-transcription updates in place.
    unique("transcripts_visit_unique").on(t.visitId),
    index("transcripts_visit_idx").on(t.visitId),
  ],
);

export const noteDrafts = tier2.table(
  "note_drafts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    visitId: uuid("visit_id").notNull(),
    practiceId: uuid("practice_id").notNull(),
    physicianId: uuid("physician_id").notNull(),
    transcriptId: uuid("transcript_id").references(() => transcripts.id),
    // Sanitized ExtractionResult keyed by FormSchema field key (TASK-038's
    // shapes); per-field review confirmations arrive with TASK-040.
    fields: jsonb("fields").notNull(),
    // Computed once at confirmation (TASK-042): { fields: {key:{distance,
    // aiLength, finalLength}}, aggregate: {...} } — the FR-014 metric.
    editDistance: jsonb("edit_distance"),
    ...timestamps,
  },
  (t) => [
    // One draft per visit — pipeline replays upsert, never duplicate.
    unique("note_drafts_visit_unique").on(t.visitId),
    foreignKey({
      columns: [t.visitId, t.practiceId, t.physicianId],
      foreignColumns: [visits.id, visits.practiceId, visits.physicianId],
    }).onDelete("cascade"),
    index("note_drafts_practice_idx").on(t.practiceId),
  ],
);

// Staff work items (TASK-053) — reception handoffs, triage alerts, later
// follow-up escalations. Role-shaped RLS (0017): assistant tasks visible to
// assistants+admins; physician tasks to physicians (own-only when
// physician_id is set). No DELETE — resolution is a status change.
export const tasks = tier2.table(
  "tasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    practiceId: uuid("practice_id").notNull(),
    assigneeRole: varchar("assignee_role", { length: 20 }).notNull(),
    physicianId: uuid("physician_id"),
    patientId: uuid("patient_id").references(() => patients.id),
    source: varchar("source", { length: 30 }).notNull(),
    detail: jsonb("detail").notNull(),
    status: varchar("status", { length: 15 }).notNull().default("open"),
    resolvedBy: uuid("resolved_by"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index("tasks_practice_status_created_idx").on(
      t.practiceId,
      t.status,
      t.createdAt,
    ),
    check(
      "tasks_assignee_role_check",
      sql`${t.assigneeRole} IN ('physician','assistant')`,
    ),
    check("tasks_status_check", sql`${t.status} IN ('open','done','dismissed')`),
  ],
);

// Confirmed clinical note — IMMUTABLE (0013 trigger forbids UPDATE/DELETE).
// One per visit; corrections append a noteAmendments row instead.
export const notes = tier2.table(
  "notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    visitId: uuid("visit_id").notNull(),
    practiceId: uuid("practice_id").notNull(),
    physicianId: uuid("physician_id").notNull(),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id),
    templateVersionId: uuid("template_version_id").notNull(),
    // { [fieldKey]: confirmedValue } — confirmed/edited values only.
    fields: jsonb("fields").notNull(),
    icd10Codes: text("icd10_codes").array().notNull().default(sql`'{}'`),
    confirmedBy: uuid("confirmed_by").notNull(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique("notes_visit_unique").on(t.visitId),
    // Pin the scoping tuple to the visit (as on note_drafts).
    foreignKey({
      columns: [t.visitId, t.practiceId, t.physicianId],
      foreignColumns: [visits.id, visits.practiceId, visits.physicianId],
    }),
    // Lets prescriptions FK the full scoping tuple.
    unique("notes_id_scope_unique").on(t.id, t.practiceId, t.physicianId),
    index("notes_practice_idx").on(t.practiceId),
    index("notes_patient_idx").on(t.patientId),
  ],
);

// WhatsApp/voice threads (TASK-049) — bodies may contain PHI. Thread key is
// (practice_id, patient_phone, channel); the webhook upserts on it. RLS is
// practice-scoped only (reception is practice-wide work — see 0016).
export const conversations = tier2.table(
  "conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    practiceId: uuid("practice_id").notNull(),
    patientPhone: varchar("patient_phone", { length: 32 }).notNull(),
    patientId: uuid("patient_id").references(() => patients.id),
    channel: varchar("channel", { length: 10 }).notNull(),
    // [{role: 'patient'|'agent'|'staff', body, ts, twilioSid?}]
    messages: jsonb("messages").notNull().default(sql`'[]'`),
    state: jsonb("state").notNull().default(sql`'{}'`),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    ...timestamps,
  },
  (t) => [
    unique("conversations_thread_unique").on(
      t.practiceId,
      t.patientPhone,
      t.channel,
    ),
    index("conversations_practice_last_message_idx").on(
      t.practiceId,
      t.lastMessageAt,
    ),
    check("conversations_channel_check", sql`${t.channel} IN ('whatsapp','voice')`),
  ],
);

export const prescriptions = tier2.table(
  "prescriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    noteId: uuid("note_id").notNull(),
    practiceId: uuid("practice_id").notNull(),
    physicianId: uuid("physician_id").notNull(),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id),
    // [{ drug, dose, frequency, duration, confirmedAt }] — each line was
    // individually confirmed in review (FR-012) before this row could exist.
    lines: jsonb("lines").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    foreignKey({
      columns: [t.noteId, t.practiceId, t.physicianId],
      foreignColumns: [notes.id, notes.practiceId, notes.physicianId],
    }),
    index("prescriptions_note_idx").on(t.noteId),
    index("prescriptions_practice_idx").on(t.practiceId),
  ],
);

// Correction of a confirmed note — same shape + supersedes + reason. Also
// immutable; a further correction supersedes it in turn (append-only history).
export const noteAmendments = tier2.table(
  "note_amendments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    visitId: uuid("visit_id").notNull(),
    practiceId: uuid("practice_id").notNull(),
    physicianId: uuid("physician_id").notNull(),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id),
    templateVersionId: uuid("template_version_id").notNull(),
    fields: jsonb("fields").notNull(),
    icd10Codes: text("icd10_codes").array().notNull().default(sql`'{}'`),
    supersedesNoteId: uuid("supersedes_note_id").notNull(),
    reason: text("reason").notNull(),
    confirmedBy: uuid("confirmed_by").notNull(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    foreignKey({
      columns: [t.visitId, t.practiceId, t.physicianId],
      foreignColumns: [visits.id, visits.practiceId, visits.physicianId],
    }),
    index("note_amendments_visit_idx").on(t.visitId),
    index("note_amendments_practice_idx").on(t.practiceId),
  ],
);

// Pre-visit intake responses (0030, TASK-055). PHI: patient-submitted health
// answers. appointment_ref is an OPAQUE tier1.appointments.id (no cross-schema
// FK). Written under the audited system context from the public intake page;
// read by the practice's clinical members via the pre-visit panel. RLS
// (practice-scoped, member-less) lives in the SQL migration.
export const intakeResponses = tier2.table(
  "intake_responses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    practiceId: uuid("practice_id").notNull(),
    appointmentRef: uuid("appointment_ref").notNull(),
    templateVersionId: uuid("template_version_id").notNull(),
    responses: jsonb("responses").notNull(),
    submittedAt: timestamp("submitted_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique("intake_responses_appointment_unique").on(
      t.practiceId,
      t.appointmentRef,
    ),
  ],
);

// Plain-language visit summaries (0031, TASK-058, FR-024): generated by the
// summary job strictly from confirmed note fields; sent_at stamps WhatsApp
// delivery (NULL = portal-only). One per visit.
export const visitSummaries = tier2.table("visit_summaries", {
  id: uuid("id").primaryKey().defaultRandom(),
  visitId: uuid("visit_id").notNull().unique(),
  noteId: uuid("note_id").notNull(),
  practiceId: uuid("practice_id").notNull(),
  physicianId: uuid("physician_id").notNull(),
  patientId: uuid("patient_id").notNull(),
  summary: text("summary").notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// Physician-triggered follow-ups (0033, TASK-060, FR-022): scheduled at
// note-confirm time, sent by the send-followups cron, responses classified
// into stable/needs_attention/urgent. status: scheduled→sent→responded→
// closed|escalated.
export const followups = tier2.table("followups", {
  id: uuid("id").primaryKey().defaultRandom(),
  visitId: uuid("visit_id").notNull(),
  patientId: uuid("patient_id").notNull(),
  physicianId: uuid("physician_id").notNull(),
  practiceId: uuid("practice_id").notNull(),
  templateVersionId: uuid("template_version_id").notNull(),
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  response: jsonb("response"),
  classification: varchar("classification", { length: 20 }),
  status: varchar("status", { length: 20 }).notNull().default("scheduled"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
