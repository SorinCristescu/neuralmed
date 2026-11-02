import {
  boolean,
  char,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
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
    // «Fără email» (0117): why the patient has no email. Cleared by a
    // trigger once an email is recorded.
    noEmailReason: text("no_email_reason"),
    cnp: char("cnp", { length: 13 }),
    // Set by the CNP checksum validator. The unique index on cnp is PARTIAL on
    // this flag: an invalid CNP must not claim the slot, because a mistyped one
    // silently merging two people is the failure that guards against (0061).
    cnpValid: boolean("cnp_valid"),
    dateOfBirth: date("date_of_birth"),
    idDocType: text("id_doc_type"),
    idDocNumber: text("id_doc_number"),
    sex: text("sex"),
    citizenship: text("citizenship"),
    addressLine: text("address_line"),
    addressCity: text("address_city"),
    addressCounty: text("address_county"),
    addressPostcode: text("address_postcode"),
    // §7 rule 15: under-18 records carry a guardian; consent flows go through
    // them, with a defined transition at majority.
    legalGuardian: jsonb("legal_guardian"),
    // 0121: the Aparținător's own email, and where every email about this
    // Pacient goes (the Aparținător's, else the Pacient's).
    guardianEmail: text("guardian_email").generatedAlwaysAs(
      sql`lower(NULLIF(btrim(legal_guardian ->> 'email'), ''))`,
    ),
    messageEmail: text("message_email").generatedAlwaysAs(
      sql`COALESCE(NULLIF(btrim(legal_guardian ->> 'email'), ''), NULLIF(btrim(email), ''))`,
    ),
    deceasedDate: date("deceased_date"),
    clerkUserId: text("clerk_user_id").unique(),
    // Registering practice — part of the visibility rule and the anti-claim
    // guard; immutable after insert (DB trigger).
    createdByPracticeId: uuid("created_by_practice_id").notNull(),
    ...timestamps,
  },
  (t) => [index("patients_phone_hash_idx").on(t.phoneHash)],
);

// 0144 (#252): the patient accepted the HG 1133 information for one
// Teleconsultație, and decided on the AI scribe listening (Q-B2, Q-B3).
// Written in the portal only; appointment_id is tier1.appointments.id.
export const teleconsultAcceptances = tier2.table("teleconsult_acceptances", {
  appointmentId: uuid("appointment_id").primaryKey(),
  practiceId: uuid("practice_id").notNull(),
  patientId: uuid("patient_id")
    .notNull()
    .references(() => patients.id, { onDelete: "cascade" }),
  infoVersion: text("info_version").notNull(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }).notNull().defaultNow(),
  acceptedByClerkUserId: text("accepted_by_clerk_user_id").notNull(),
  scribeConsent: boolean("scribe_consent").notNull().default(false),
  scribeDecidedAt: timestamp("scribe_decided_at", { withTimezone: true }).notNull().defaultNow(),
});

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
    // Phase A (0061). `channel` from the spec is deliberately NOT added —
    // `method` above already carries it, and two columns meaning the same
    // thing is how a record becomes ambiguous about which is authoritative.
    legalBasis: text("legal_basis"),
    /** Which consent TEXT was agreed to — without it a later wording change
     *  makes every prior consent unprovable. */
    documentVersion: text("document_version"),
    evidencePath: text("evidence_path"),
    collectedBy: uuid("collected_by"),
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
    // 0119: 'whatsapp' only on consents from before WhatsApp went (ADR-0002).
    check(
      "consents_no_new_whatsapp",
      sql`${t.method} <> 'whatsapp' OR ${t.createdAt} < TIMESTAMPTZ '2026-10-27 00:00:00+02'`,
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
    // `fields` was dropped in 0063 (W4-d): per-field values live in
    // tier2.visit_note_field. This row remains the ANCHOR — transcript link,
    // edit-distance result, and the FOR UPDATE lock that serializes review
    // against confirmation.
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
    // 0119: 'whatsapp' only on threads from before WhatsApp went (ADR-0002).
    check(
      "conversations_no_new_whatsapp",
      sql`${t.channel} <> 'whatsapp' OR ${t.createdAt} < TIMESTAMPTZ '2026-10-27 00:00:00+02'`,
    ),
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
// note-confirm time, sent and answered on WhatsApp, responses classified
// into stable/needs_attention/urgent. status: scheduled→sent→responded→
// closed|escalated. Nothing writes here since WhatsApp went (ADR-0002): the
// follow-up comes back with the patient portal; old rows stay as history.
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

// ---------------------------------------------------------------------------
// Cumulative clinical record (0060) — W3 / spec Phase B.
// What the patient carries between visits, as opposed to what happened at one
// encounter. Spec: docs/patient-record-implementation-en.md §3.3.
// ---------------------------------------------------------------------------

// ⚠️ SAFETY-CRITICAL, and the one table in this schema whose visibility rule
// differs from every other: an allergy is surfaced at prescribing EVEN WHEN
// UNCONFIRMED (§4.5, §7 rule 7). Elsewhere `confirmedAt IS NULL` means
// "invisible to the record"; here it means "visible, and visibly marked as a
// patient declaration". Any query that filters this table on confirmedAt
// before showing it at prescribing is a defect — the confirmation gate governs
// what becomes RECORD, never what becomes a SAFETY SIGNAL.
export const patientAllergy = tier2.table("patient_allergy", {
  id: uuid("id").primaryKey().defaultRandom(),
  patientId: uuid("patient_id")
    .notNull()
    .references(() => patients.id),
  practiceId: uuid("practice_id").notNull(),
  // Identity is the terminology code; cim/atc are bindings snapshotted at
  // record time so a catalogue revision cannot rewrite history (audit R8).
  allergenCode: text("allergen_code"),
  cimCode: text("cim_code"),
  atcCode: text("atc_code"),
  /** Always human-readable, even when coded — a row must never read as blank. */
  allergenText: text("allergen_text").notNull(),
  allergenType: text("allergen_type").notNull().default("other"),
  reactionCode: text("reaction_code"),
  reactionText: text("reaction_text"),
  /** ⚠️ Recorded by the physician, never computed (§7 rule 11). */
  severity: text("severity"),
  onsetDate: date("onset_date"),
  notes: text("notes"),
  status: text("status").notNull().default("active"),
  /** §7 rule 8 — deactivation needs a physician AND a reason; DB-enforced. */
  deactivatedBy: uuid("deactivated_by"),
  deactivatedAt: timestamp("deactivated_at", { withTimezone: true }),
  deactivationReason: text("deactivation_reason"),
  source: text("source").notNull().default("physician"),
  recordedBy: uuid("recorded_by"),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  confirmedBy: uuid("confirmed_by"),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
});

export const patientHistoryItem = tier2.table("patient_history_item", {
  id: uuid("id").primaryKey().defaultRandom(),
  patientId: uuid("patient_id")
    .notNull()
    .references(() => patients.id),
  practiceId: uuid("practice_id").notNull(),
  category: text("category").notNull(),
  itemCode: text("item_code"),
  icd10Code: text("icd10_code"),
  description: text("description").notNull(),
  onsetDate: date("onset_date"),
  resolvedDate: date("resolved_date"),
  status: text("status").notNull().default("active"),
  source: text("source").notNull().default("physician"),
  originVisitId: uuid("origin_visit_id"),
  recordedBy: uuid("recorded_by"),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  // Unlike allergies, conditions and procedures DO wait for confirmation
  // before entering the cumulative history (§4.5).
  confirmedBy: uuid("confirmed_by"),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
});

export const patientMedication = tier2.table("patient_medication", {
  id: uuid("id").primaryKey().defaultRandom(),
  patientId: uuid("patient_id")
    .notNull()
    .references(() => patients.id),
  practiceId: uuid("practice_id").notNull(),
  cimCode: text("cim_code"),
  freeText: text("free_text"),
  dci: text("dci"),
  dose: text("dose"),
  frequency: text("frequency"),
  route: text("route"),
  startedOn: date("started_on"),
  endedOn: date("ended_on"),
  prescribedExternally: boolean("prescribed_externally").notNull().default(false),
  status: text("status").notNull().default("active"),
  source: text("source").notNull().default("physician"),
  recordedBy: uuid("recorded_by"),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  confirmedBy: uuid("confirmed_by"),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
});

// A SEPARATE entity from medication (medicines brief §8). The separation is
// the safety property: a supplement is structurally incapable of reaching a
// prescription field, which a shared table with a `kind` column would not
// guarantee.
export const patientSupplement = tier2.table("patient_supplement", {
  id: uuid("id").primaryKey().defaultRandom(),
  patientId: uuid("patient_id")
    .notNull()
    .references(() => patients.id),
  practiceId: uuid("practice_id").notNull(),
  supplementId: uuid("supplement_id"),
  freeText: text("free_text").notNull(),
  dose: text("dose"),
  startedOn: date("started_on"),
  endedOn: date("ended_on"),
  status: text("status").notNull().default("active"),
  source: text("source").notNull().default("patient_declared"),
  recordedBy: uuid("recorded_by"),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// Patient core, Phase A (0061). Spec §3.2.
// ---------------------------------------------------------------------------

// The explicit practice–patient relationship. Materialises what was previously
// only implicit (a visit or a consent existed) and carries what those cannot:
// when the practice first took the patient on, their legacy record number from
// a migrated system, and the referring GP.
//
// ⚠️ This table is one of only TWO things that can BOOTSTRAP visibility (the
// other is being the registrar). The visit and consent branches of
// tier2.patient_visible() cannot: their INSERT policies carry an anti-claim
// guard requiring prior visibility, so they preserve access rather than grant
// it. See tests/isolation/patient-visibility.test.ts.
export const practicePatient = tier2.table(
  "practice_patient",
  {
    practiceId: uuid("practice_id").notNull(),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    familyDoctor: text("family_doctor"),
    internalCode: text("internal_code"),
    status: text("status").notNull().default("active"),
  },
  (t) => [primaryKey({ columns: [t.practiceId, t.patientId] })],
);

// Insurance status — drives reimbursement and the service package.
//
// ⚠️ `verifiedAt`/`verifiedSource` record WHAT WE WERE TOLD AND WHEN, never a
// claim of our own. A patient's insurance status at a past date is the one
// field in the record that is genuinely unrecoverable later, and the
// authoritative answer is the state's (state-platform-alignment.md §3.3).
export const patientInsurance = tier2.table("patient_insurance", {
  id: uuid("id").primaryKey().defaultRandom(),
  patientId: uuid("patient_id")
    .notNull()
    .references(() => patients.id),
  practiceId: uuid("practice_id").notNull(),
  insured: boolean("insured").notNull(),
  houseCode: text("house_code"),
  category: text("category"),
  exemptionBasis: text("exemption_basis"),
  validFrom: date("valid_from"),
  validTo: date("valid_to"),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  verifiedSource: text("verified_source"),
  recordedBy: uuid("recorded_by"),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
});
