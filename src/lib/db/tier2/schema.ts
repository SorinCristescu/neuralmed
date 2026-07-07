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
