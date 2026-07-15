import {
  boolean,
  char,
  check,
  index,
  integer,
  jsonb,
  pgSchema,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

// Mirrors db/migrations/0002_tier1_core.sql + 0005_forms.sql +
// 0006_ai_usage.sql. SQL migrations are the source of truth (SQL-first,
// applied by CI/psql — never drizzle push); this schema exists for typed
// queries.
export const tier1 = pgSchema("tier1");

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
};

export const practices = tier1.table("practices", {
  id: uuid("id").primaryKey().defaultRandom(),
  clerkOrgId: text("clerk_org_id").notNull().unique(),
  name: varchar("name", { length: 255 }).notNull(),
  specialty: varchar("specialty", { length: 100 }).notNull(),
  whatsappNumber: varchar("whatsapp_number", { length: 32 }),
  voiceNumber: varchar("voice_number", { length: 32 }),
  cnasContracted: boolean("cnas_contracted").notNull().default(false),
  cnasDetails: jsonb("cnas_details"),
  subscriptionTier: varchar("subscription_tier", { length: 20 })
    .notNull()
    .default("starter"),
  stripeCustomerId: text("stripe_customer_id"),
  stripeSubscriptionId: text("stripe_subscription_id"),
  settings: jsonb("settings").notNull().default({}),
  onboardingState: varchar("onboarding_state", { length: 30 })
    .notNull()
    .default("created"),
  ...timestamps,
});

export const members = tier1.table(
  "members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    practiceId: uuid("practice_id")
      .notNull()
      .references(() => practices.id, { onDelete: "cascade" }),
    clerkUserId: text("clerk_user_id").notNull(),
    // keep column name `role`; it now holds the clinical function.
    role: varchar("role", { length: 20 }).notNull().default("none"),
    isAdmin: boolean("is_admin").notNull().default(false),
    displayName: varchar("display_name", { length: 255 }).notNull(),
    specialty: varchar("specialty", { length: 100 }),
    ...timestamps,
  },
  (t) => [
    unique().on(t.practiceId, t.clerkUserId),
    index("members_practice_idx").on(t.practiceId),
    check("members_role_check", sql`${t.role} IN ('physician','assistant','none')`),
  ],
);

export const visitTypes = tier1.table(
  "visit_types",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    practiceId: uuid("practice_id")
      .notNull()
      .references(() => practices.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 120 }).notNull(),
    specialty: varchar("specialty", { length: 100 }).notNull(),
    durationMin: integer("duration_min").notNull().default(30),
    priceCents: integer("price_cents").notNull().default(0),
    currency: char("currency", { length: 3 }).notNull().default("RON"),
    noteTemplateId: uuid("note_template_id"),
    intakeTemplateId: uuid("intake_template_id"),
    active: boolean("active").notNull().default(true),
    ...timestamps,
  },
  (t) => [index("visit_types_practice_idx").on(t.practiceId)],
);

export const memberAvailability = tier1.table(
  "member_availability",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    practiceId: uuid("practice_id")
      .notNull()
      .references(() => practices.id, { onDelete: "cascade" }),
    memberId: uuid("member_id")
      .notNull()
      .references(() => members.id, { onDelete: "cascade" }),
    weekday: smallint("weekday").notNull(), // 0 = Monday
    startTime: time("start_time").notNull(),
    endTime: time("end_time").notNull(),
    ...timestamps,
  },
  (t) => [
    index("member_availability_member_idx").on(t.memberId, t.weekday),
    check("member_availability_weekday_check", sql`${t.weekday} BETWEEN 0 AND 6`),
    check("member_availability_range_check", sql`${t.endTime} > ${t.startTime}`),
  ],
);

export const formTemplates = tier1.table(
  "form_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    practiceId: uuid("practice_id")
      .notNull()
      .references(() => practices.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 20 }).notNull(),
    name: varchar("name", { length: 160 }).notNull(),
    status: varchar("status", { length: 15 }).notNull().default("draft"),
    currentVersion: integer("current_version").notNull().default(0), // 0 = never published
    source: varchar("source", { length: 20 }).notNull().default("builder"),
    // AI drafting failure surfaced in the builder (US-002 edge, 0007).
    draftError: text("draft_error"),
    ...timestamps,
  },
  (t) => [
    index("form_templates_practice_idx").on(t.practiceId, t.kind),
    check(
      "form_templates_kind_check",
      sql`${t.kind} IN ('clinical_note','previsit_intake','followup','consent','admin_doc')`,
    ),
    check(
      "form_templates_status_check",
      sql`${t.status} IN ('draft','active','archived')`,
    ),
    check(
      "form_templates_source_check",
      sql`${t.source} IN ('builder','ai_upload','starter_template')`,
    ),
  ],
);

// schema JSONB holds a FormSchema (src/features/forms/schema.ts) — validated
// at the application boundary with Zod; published rows are immutable (DB
// trigger, FR-004).
export const formTemplateVersions = tier1.table(
  "form_template_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    templateId: uuid("template_id")
      .notNull()
      .references(() => formTemplates.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    schema: jsonb("schema").notNull(),
    publishedBy: uuid("published_by").references(() => members.id),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    unique().on(t.templateId, t.version),
    index("form_template_versions_template_idx").on(
      t.templateId,
      t.version.desc(),
    ),
    check("form_template_versions_version_check", sql`${t.version} > 0`),
  ],
);

// Per-practice AI token accounting — task label + counts only, no content.
export const aiUsage = tier1.table(
  "ai_usage",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    practiceId: uuid("practice_id")
      .notNull()
      .references(() => practices.id, { onDelete: "cascade" }),
    task: varchar("task", { length: 30 }).notNull(),
    model: varchar("model", { length: 60 }).notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("ai_usage_practice_idx").on(t.practiceId, t.createdAt),
    check(
      "ai_usage_task_check",
      sql`${t.task} IN ('classify','chat','redact_pass','extract','form_draft')`,
    ),
  ],
);

// ICD-10 RO nomenclature (0008/0009) — the only source icd10 safety fields
// accept; searched via public.f_unaccent + pg_trgm (see icd10.ts).
export const icd10Codes = tier1.table("icd10_codes", {
  code: varchar("code", { length: 10 }).primaryKey(),
  labelRo: text("label_ro").notNull(),
});

export const memberTimeOff = tier1.table(
  "member_time_off",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    practiceId: uuid("practice_id")
      .notNull()
      .references(() => practices.id, { onDelete: "cascade" }),
    memberId: uuid("member_id")
      .notNull()
      .references(() => members.id, { onDelete: "cascade" }),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    reason: varchar("reason", { length: 160 }),
    ...timestamps,
  },
  (t) => [
    index("member_time_off_member_idx").on(t.memberId, t.startsAt),
    check("member_time_off_range_check", sql`${t.endsAt} > ${t.startsAt}`),
  ],
);

// Appointments live in tier1 (0015). patient_ref is an OPAQUE tier2.patients.id
// with no cross-schema FK. Double-booking per physician is a DB-level GiST
// exclusion constraint (not expressible in drizzle — see the migration). tier1
// has no FORCE RLS, so callers MUST scope by practiceId.
export const appointments = tier1.table(
  "appointments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    practiceId: uuid("practice_id")
      .notNull()
      .references(() => practices.id, { onDelete: "cascade" }),
    physicianId: uuid("physician_id")
      .notNull()
      .references(() => members.id),
    visitTypeId: uuid("visit_type_id")
      .notNull()
      .references(() => visitTypes.id),
    patientRef: uuid("patient_ref").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    status: varchar("status", { length: 20 }).notNull().default("booked"),
    channel: varchar("channel", { length: 15 }).notNull(),
    reminderT24SentAt: timestamp("reminder_t24_sent_at", { withTimezone: true }),
    reminderT2SentAt: timestamp("reminder_t2_sent_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index("appointments_practice_starts_idx").on(t.practiceId, t.startsAt),
    index("appointments_practice_status_starts_idx").on(
      t.practiceId,
      t.status,
      t.startsAt,
    ),
    index("appointments_physician_starts_idx").on(t.physicianId, t.startsAt),
    check(
      "appointments_status_check",
      sql`${t.status} IN ('booked','confirmed','completed','no_show','cancelled')`,
    ),
    check(
      "appointments_channel_check",
      sql`${t.channel} IN ('whatsapp','phone_ai','staff','portal')`,
    ),
    check("appointments_range_check", sql`${t.endsAt} > ${t.startsAt}`),
  ],
);
