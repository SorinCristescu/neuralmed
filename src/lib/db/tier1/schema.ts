import {
  boolean,
  char,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgSchema,
  primaryKey,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
  type AnyPgColumn,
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
  // 0086: demo cabinets (docs/plans/cabinet-demo.md); NULL in production.
  demoOwner: text("demo_owner"),
  demoSeedVersion: integer("demo_seed_version"),
  // 0097: demo only — the phone the cabinet's owner calls the demo number from.
  demoCallerPhone: varchar("demo_caller_phone", { length: 32 }),
  demoCallerPhoneAt: timestamp("demo_caller_phone_at", { withTimezone: true }),
  demoSeedClaimedAt: timestamp("demo_seed_claimed_at", { withTimezone: true }),
  demoSeededAt: timestamp("demo_seeded_at", { withTimezone: true }),
  // 0103: Platform → Clienți switch. Off = no call goes through Twilio for
  // this cabinet (src/features/platform/serviceSwitches.ts). The WhatsApp
  // switch was dropped by 0119.
  voiceEnabled: boolean("voice_enabled").notNull().default(true),
  // 0143 (#250): the admin turned Telemedicina on alone, declaring the
  // cabinet an authorised medical unit (Q-A1); who and when.
  telemedicineEnabled: boolean("telemedicine_enabled").notNull().default(false),
  telemedicineEnabledAt: timestamp("telemedicine_enabled_at", { withTimezone: true }),
  telemedicineEnabledBy: text("telemedicine_enabled_by"),
  name: varchar("name", { length: 255 }).notNull(),
  specialty: varchar("specialty", { length: 100 }).notNull(),
  // Telephony lives in tier1.cabinet_telephony (0051) — the cabinet's own
  // line and the number we provision are different things, and practices
  // had no way to express that.
  cnasContracted: boolean("cnas_contracted").notNull().default(false),
  cnasDetails: jsonb("cnas_details"),
  subscriptionTier: varchar("subscription_tier", { length: 20 })
    .notNull()
    .default("starter"),
  stripeCustomerId: text("stripe_customer_id"),
  stripeSubscriptionId: text("stripe_subscription_id"),
  // Billing lifecycle (0035): account-health gate layered on subscriptionTier.
  billingStatus: varchar("billing_status", { length: 20 })
    .notNull()
    .default("active"),
  graceUntil: timestamp("grace_until", { withTimezone: true }),
  settings: jsonb("settings").notNull().default({}),
  onboardingState: varchar("onboarding_state", { length: 30 })
    .notNull()
    .default("created"),
  // Contact + postal address (0026) — non-PHI business data for the Platform
  // HQ Clients view; nullable, populated by onboarding/settings.
  contactEmail: varchar("contact_email", { length: 255 }),
  contactPhone: varchar("contact_phone", { length: 32 }),
  addressLine: varchar("address_line", { length: 255 }),
  city: varchar("city", { length: 120 }),
  county: varchar("county", { length: 120 }),
  postalCode: varchar("postal_code", { length: 20 }),
  ...timestamps,
});

// Platform HQ staff (0024) — NeuralMed's own employees, NOT practice members.
// superAdmin is env-only (SUPERADMIN_CLERK_IDS), never stored here.
export const platformStaff = tier1.table(
  "platform_staff",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clerkUserId: text("clerk_user_id").unique(),
    email: varchar("email", { length: 255 }).notNull().unique(),
    platformRole: varchar("platform_role", { length: 20 }).notNull(),
    status: varchar("status", { length: 15 }).notNull().default("invited"),
    invitedBy: text("invited_by"),
    ...timestamps,
  },
  (t) => [
    index("platform_staff_role_idx").on(t.platformRole),
    check(
      "platform_staff_role_check",
      sql`${t.platformRole} IN ('marketer','sales','financial')`,
    ),
    check(
      "platform_staff_status_check",
      sql`${t.status} IN ('invited','active','suspended')`,
    ),
  ],
);

// Non-medical account directory (0025) — the person as a portable account.
// NO PHI: name/email/phone only. patient_ref is an opaque tier2.patients.id
// with no cross-schema FK. Seed of the portability initiative (B).
export const userAccounts = tier1.table(
  "user_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clerkUserId: text("clerk_user_id").unique(),
    patientRef: uuid("patient_ref"),
    fullName: varchar("full_name", { length: 255 }).notNull(),
    email: varchar("email", { length: 255 }),
    phone: varchar("phone", { length: 32 }),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    contactConsent: boolean("contact_consent").notNull().default(false),
    ...timestamps,
  },
  (t) => [
    index("user_accounts_status_idx").on(t.status),
    uniqueIndex("user_accounts_patient_ref_idx")
      .on(t.patientRef)
      .where(sql`${t.patientRef} IS NOT NULL`),
    check(
      "user_accounts_status_check",
      sql`${t.status} IN ('active','invited','suspended','deactivated')`,
    ),
  ],
);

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
    // Physician stamp code (0072). Required on every issued document
    // (spec §5.4); NULL for assistants and receptionists, who have none.
    parafa: varchar("parafa", { length: 32 }),
    // 0086: one of the four demo personas (demo cabinets only).
    demoPersona: varchar("demo_persona", { length: 12 }),
    // 0140 (#178): a suspended member cannot enter the cabinet nor take new
    // bookings. admin_until: the admin grant lapses then; NULL = permanent.
    status: varchar("status", { length: 12 }).notNull().default("active"),
    suspendedAt: timestamp("suspended_at", { withTimezone: true }),
    adminUntil: timestamp("admin_until", { withTimezone: true }),
    // 0143 (#250): picked for Teleconsultații; their test call passed (Q-A7).
    teleconsultEnabled: boolean("teleconsult_enabled").notNull().default(false),
    teleconsultTestPassedAt: timestamp("teleconsult_test_passed_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    unique().on(t.practiceId, t.clerkUserId),
    index("members_practice_idx").on(t.practiceId),
    check("members_role_check", sql`${t.role} IN ('physician','assistant','receptionist','none')`),
    check("members_status_check", sql`${t.status} IN ('active','suspended')`),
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
    // «Se poate programa online» (0122): the patient portal offers it (#87).
    onlineBooking: boolean("online_booking").notNull().default(false),
    // 0143 (#250): «office» or «video» (Q-A4); a video one costs more than 0 (Q-P4).
    modality: text("modality").notNull().default("office"),
    ...timestamps,
  },
  (t) => [
    index("visit_types_practice_idx").on(t.practiceId),
    check("visit_types_modality_check", sql`${t.modality} IN ('office','video')`),
    check("visit_types_video_price_check", sql`${t.modality} <> 'video' OR ${t.priceCents} > 0`),
  ],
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
    // 0143 (#250): the interval serves «office», «video» or «both» (Q-A3).
    modality: text("modality").notNull().default("office"),
    ...timestamps,
  },
  (t) => [
    index("member_availability_member_idx").on(t.memberId, t.weekday),
    check("member_availability_modality_check", sql`${t.modality} IN ('office','video','both')`),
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
    // W8 (0068) — the fork's side of the lineage relationship.
    sourceStarterKey: text("source_starter_key"),
    sourceVersion: integer("source_version"),
    // 0100: a copy the platform put there and keeps current (rollout.ts),
    // until the cabinet publishes its own version.
    managedByPlatform: boolean("managed_by_platform").notNull().default(false),
    // 🔴 The inherited core (spec §5.3): keys a fork may not remove or retype.
    // Derived at fork time by deriveLockedKeys, never hand-maintained.
    lockedFieldKeys: text("locked_field_keys").array().notNull().default(sql`'{}'`),
    ...timestamps,
  },
  (t) => [
    index("form_templates_practice_idx").on(t.practiceId, t.kind),
    check(
      "form_templates_kind_check",
      sql`${t.kind} IN ('clinical_note','previsit_intake','followup','consent','admin_doc','medical_document')`,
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

// W6: portability identity links (account ↔ patient row per practice).
export const userAccountLinks = tier1.table(
  "user_account_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => userAccounts.id, { onDelete: "cascade" }),
    practiceId: uuid("practice_id")
      .notNull()
      .references(() => practices.id, { onDelete: "cascade" }),
    patientRef: uuid("patient_ref").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique().on(t.accountId, t.practiceId),
    unique().on(t.practiceId, t.patientRef),
  ],
);

// W4: campaign target entities (CUI-keyed; see 0044 for the compliance
// posture — opt-outs and activities stay raw-SQL in campaigns.ts).
export const cabinetTargets = tier1.table(
  "cabinet_targets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    denumire: varchar("denumire", { length: 255 }).notNull(),
    cui: varchar("cui", { length: 20 }).notNull().unique(),
    specialitate: varchar("specialitate", { length: 100 }),
    judet: varchar("judet", { length: 60 }),
    oras: varchar("oras", { length: 120 }),
    adresa: varchar("adresa", { length: 255 }),
    telefonReceptie: varchar("telefon_receptie", { length: 32 }),
    emailCabinet: varchar("email_cabinet", { length: 255 }),
    inContractCnas: boolean("in_contract_cnas"),
    sursa: varchar("sursa", { length: 60 }).notNull(),
    status: varchar("status", { length: 20 }).notNull().default("identificat"),
    notes: text("notes"),
    ...timestamps,
  },
  (t) => [index("cabinet_targets_status_idx").on(t.status)],
);

// Mirrors 0044: append-only touch log (UPDATE/DELETE revoked from
// tier1_worker). Read here by Automatizări; campaigns.ts writes it.
export const campaignActivities = tier1.table("campaign_activities", {
  id: uuid("id").primaryKey().defaultRandom(),
  targetId: uuid("target_id")
    .notNull()
    .references(() => cabinetTargets.id, { onDelete: "cascade" }),
  kind: varchar("kind", { length: 15 }).notNull(),
  summary: varchar("summary", { length: 500 }).notNull(),
  actor: varchar("actor", { length: 120 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// W5: platform daily rollup (counts only), staff push, demo bookings.
export const platformDailyStats = tier1.table(
  "platform_daily_stats",
  {
    day: date("day").notNull(),
    practiceId: uuid("practice_id")
      .notNull()
      .references(() => practices.id, { onDelete: "cascade" }),
    confirmedNotes: integer("confirmed_notes").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.day, t.practiceId] })],
);

export const platformPushSubscriptions = tier1.table(
  "platform_push_subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clerkUserId: text("clerk_user_id").notNull(),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("platform_push_user_idx").on(t.clerkUserId)],
);

// The Cont de pacient's devices and preferences (0124, #89), keyed on the
// Clerk user like the platform staff's.
export const patientPushSubscriptions = tier1.table(
  "patient_push_subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clerkUserId: text("clerk_user_id").notNull(),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("patient_push_user_idx").on(t.clerkUserId)],
);

export const patientNotificationPrefs = tier1.table("patient_notification_prefs", {
  clerkUserId: text("clerk_user_id").primaryKey(),
  push: boolean("push").notNull().default(true),
  recall: boolean("recall").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// 0090: demo requests from the /contact form (Campanii + Baze de date →
// Cereri demo). Replaced demo_bookings (0045, dropped in 0091); the
// preferred days are real dates (yyyy-mm-dd), at most 5.
export const demoRequests = tier1.table(
  "demo_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cabinetTargetId: uuid("cabinet_target_id").references(() => cabinetTargets.id, {
      onDelete: "set null",
    }),
    practiceName: varchar("practice_name", { length: 255 }).notNull(),
    contactName: varchar("contact_name", { length: 160 }).notNull(),
    email: varchar("email", { length: 255 }).notNull(),
    phone: varchar("phone", { length: 32 }),
    address: varchar("address", { length: 300 }),
    city: varchar("city", { length: 80 }),
    preferredDates: date("preferred_dates").array().notNull().default(sql`'{}'::date[]`),
    // 0092: link | online | onsite (DEMO_TYPES), hour slots for online.
    demoType: varchar("demo_type", { length: 8 }).notNull().default("link"),
    preferredSlots: text("preferred_slots").array().notNull().default(sql`'{}'::text[]`),
    message: varchar("message", { length: 2000 }),
    status: varchar("status", { length: 12 }).notNull().default("new"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("demo_requests_status_idx").on(t.status, t.createdAt),
    index("demo_requests_email_idx").on(t.email, t.createdAt),
  ],
);

// 0093: prospect access to the demo app, issued from Cereri demo. The link
// is <id>.<hmac(id)> (features/demo/access.ts); nothing secret is stored.
export const demoAccess = tier1.table(
  "demo_access",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: varchar("email", { length: 255 }).notNull(),
    requestId: uuid("request_id").references(() => demoRequests.id, { onDelete: "set null" }),
    practiceName: varchar("practice_name", { length: 255 }).notNull(),
    contactName: varchar("contact_name", { length: 160 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    clerkUserId: varchar("clerk_user_id", { length: 64 }),
    clerkUserOwned: boolean("clerk_user_owned").notNull().default(false),
    cleanedAt: timestamp("cleaned_at", { withTimezone: true }),
    sentCount: integer("sent_count").notNull().default(0),
    lastSentAt: timestamp("last_sent_at", { withTimezone: true }),
    firstUsedAt: timestamp("first_used_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("demo_access_email_idx").on(t.email, t.createdAt)],
);

// 0088: the newsletter list fed by the /contact form (Baze de date →
// Newslettere). One row per email (unique, lowercased by the action);
// unsubscribed_at is the opt-out marker. Replaced newsletter_subscribers
// (0076, dropped in 0089).
export const newsletters = tier1.table(
  "newsletters",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: varchar("email", { length: 255 }).notNull().unique(),
    lang: char("lang", { length: 2 }).notNull().default("ro"),
    source: varchar("source", { length: 40 }).notNull().default("contact"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    unsubscribedAt: timestamp("unsubscribed_at", { withTimezone: true }),
  },
  (t) => [index("newsletters_created_idx").on(t.createdAt)],
);

// W3: append-only billing events (Stripe webhook side-log → financial view).
export const billingEvents = tier1.table(
  "billing_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    practiceId: uuid("practice_id")
      .notNull()
      .references(() => practices.id, { onDelete: "cascade" }),
    stripeEventType: varchar("stripe_event_type", { length: 60 }).notNull(),
    subscriptionTier: varchar("subscription_tier", { length: 20 }),
    billingStatus: varchar("billing_status", { length: 20 }),
    graceUntil: timestamp("grace_until", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("billing_events_practice_idx").on(t.practiceId, t.createdAt)],
);

// W2: platform-default form templates (operator-managed starter library).
export const platformFormTemplates = tier1.table("platform_form_templates", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: varchar("key", { length: 64 }).notNull().unique(),
  kind: varchar("kind", { length: 20 }).notNull(),
  name: varchar("name", { length: 160 }).notNull(),
  schema: jsonb("schema").notNull(),
  // 0081: the builder's autosave target; Publish copies it to `schema`.
  draftSchema: jsonb("draft_schema"),
  // W6 (0066). Orders the starter catalogue by the physician's specialty; it
  // never filters it — §6: specialties drive what is OFFERED, not allowed.
  specialty: text("specialty").references(() => specialty.code),
  // W8 (0068). A fork stores the version it copied, so "is this fork stale" is
  // an integer comparison rather than a schema diff.
  version: integer("version").notNull().default(1),
  // 🔴 §5.5's first auto-merge category, recorded per version rather than
  // inferred: no diff can tell a legally mandated wording change from an
  // editorial one, so an operator marks it and the merge engine trusts
  // nothing else.
  mandatedChange: boolean("mandated_change").notNull().default(false),
  changeNote: text("change_note"),
  active: boolean("active").notNull().default(true),
  // 0100: every cabinet gets a published copy (rollout.ts).
  appliesToAll: boolean("applies_to_all").notNull().default(false),
  ...timestamps,
});

// W8 (0068) — upstream change tracking for a practice fork. Keyed by the
// STARTER KEY rather than a uuid: resolveStarter resolves from either a
// platform row or a code constant, and the key is the identity that spans
// both. See 0068's header.
export const templateLineage = tier1.table("template_lineage", {
  practiceTemplateId: uuid("practice_template_id")
    .primaryKey()
    .references(() => formTemplates.id, { onDelete: "cascade" }),
  sourceStarterKey: text("source_starter_key").notNull(),
  forkedFromVersion: integer("forked_from_version").notNull(),
  forkedAt: timestamp("forked_at", { withTimezone: true }).notNull().defaultNow(),
  // Acknowledged, not merged — a practice that read the change and chose to
  // stay has answered, and must not be asked again until the NEXT version.
  upstreamVersionSeen: integer("upstream_version_seen"),
  divergence: jsonb("divergence"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// Every AUTOMATIC merge, recorded because it was automatic. Without this,
// "we changed your consent form without telling you" and "your consent form
// was never changed" are the same observable state.
export const templateMergeLog = tier1.table("template_merge_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  practiceTemplateId: uuid("practice_template_id")
    .notNull()
    .references(() => formTemplates.id, { onDelete: "cascade" }),
  practiceId: uuid("practice_id")
    .notNull()
    .references(() => practices.id, { onDelete: "cascade" }),
  sourceStarterKey: text("source_starter_key").notNull(),
  fromVersion: integer("from_version"),
  toVersion: integer("to_version").notNull(),
  reason: text("reason").notNull(),
  previousSchema: jsonb("previous_schema").notNull(),
  changeNote: text("change_note"),
  mergedAt: timestamp("merged_at", { withTimezone: true }).notNull().defaultNow(),
});

// Document templates — referrals, letters and certificates (0067, W7).
// tier1 because a template is practice CONFIGURATION, not patient data.
// practice_id NULL = platform-provided, the same two-level shape
// platformFormTemplates has for forms.
export const documentTemplate = tier1.table("document_template", {
  id: uuid("id").primaryKey().defaultRandom(),
  practiceId: uuid("practice_id").references(() => practices.id, {
    onDelete: "cascade",
  }),
  kind: text("kind").notNull(),
  name: text("name").notNull(),
  // 🔴 A statutory form's layout is prescribed and must not be restyled
  // (spec §5.4). issueGuard() refuses a practice-authored official form.
  isOfficialForm: boolean("is_official_form").notNull().default(false),
  version: integer("version").notNull().default(1),
  status: text("status").notNull().default("draft"),
  // The body, carrying {{placeholders}} from spec §8.5.
  body: text("body").notNull(),
  // Validated BEFORE rendering, independently of what the body references.
  requiredFields: text("required_fields").array().notNull().default(sql`'{}'`),
  statusNote: text("status_note"),
  ...timestamps,
});

// Kiosk device registry (0071, W11). tier1 and NOT tier2 deliberately: a
// device row carries no patient data at all — a label, a token hash, a
// heartbeat. A compromised registry leaks the existence of tablets, not people.
export const kioskDevice = tier1.table("kiosk_device", {
  id: uuid("id").primaryKey().defaultRandom(),
  practiceId: uuid("practice_id")
    .notNull()
    .references(() => practices.id, { onDelete: "cascade" }),
  label: text("label").notNull(),
  // ⚠️ Hashed. A device token is a long-lived credential on a tablet in a
  // waiting room — the one most likely to be physically stolen.
  deviceTokenHash: text("device_token_hash").notNull().unique(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  active: boolean("active").notNull().default(true),
  ...timestamps,
});

// TASK-097: structured 30/90-day pilot feedback — business data, no PHI.
export const feedback = tier1.table(
  "feedback",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    practiceId: uuid("practice_id")
      .notNull()
      .references(() => practices.id, { onDelete: "cascade" }),
    memberId: uuid("member_id")
      .notNull()
      .references(() => members.id, { onDelete: "cascade" }),
    milestone: varchar("milestone", { length: 10 }).notNull(),
    score: smallint("score").notNull(),
    answers: jsonb("answers").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique().on(t.practiceId, t.memberId, t.milestone),
    index("feedback_practice_idx").on(t.practiceId, t.milestone),
    check("feedback_milestone_check", sql`${t.milestone} IN ('day30','day90')`),
    check("feedback_score_check", sql`${t.score} BETWEEN 1 AND 5`),
  ],
);

// Per-practice AI token accounting — task label + counts only, no content.
// 0136: one row per question to the doctor's assistant, for its per-Membru
// limits (src/features/assistant/server/limits.ts). Who and when only.
export const assistantRequest = tier1.table("assistant_request", {
  id: uuid("id").primaryKey().defaultRandom(),
  practiceId: uuid("practice_id")
    .notNull()
    .references(() => practices.id, { onDelete: "cascade" }),
  memberId: uuid("member_id")
    .notNull()
    .references(() => members.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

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
    // 0135: prompt caching — tokens read from and written to the cache.
    cacheReadTokens: integer("cache_read_tokens").notNull().default(0),
    cacheWriteTokens: integer("cache_write_tokens").notNull().default(0),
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

// Per-practice ElevenLabs accounting (0074). STT bills per hour and TTS per
// character, so exactly one unit column is meaningful per row; see
// docs/decisions/elevenlabs-model-and-plan.md.
export const voiceUsage = tier1.table(
  "voice_usage",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    practiceId: uuid("practice_id")
      .notNull()
      .references(() => practices.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 20 }).notNull(),
    model: varchar("model", { length: 60 }).notNull(),
    audioSeconds: integer("audio_seconds").notNull().default(0),
    characters: integer("characters").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("voice_usage_practice_idx").on(t.practiceId, t.createdAt),
    check(
      "voice_usage_kind_check",
      sql`${t.kind} IN ('stt_batch','stt_realtime','tts')`,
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
    // 0143 (#250): «office» or «video», copied from the visit type.
    modality: text("modality").notNull().default("office"),
    reminderT24SentAt: timestamp("reminder_t24_sent_at", { withTimezone: true }),
    // 0144 (#252): the memento 10 minutes before a Teleconsultație, claimed by stamping it.
    reminderT10SentAt: timestamp("reminder_t10_sent_at", { withTimezone: true }),
    reminderT2SentAt: timestamp("reminder_t2_sent_at", { withTimezone: true }),
    // 0079: a move is recorded, not just applied — the calendar counts them.
    rescheduledAt: timestamp("rescheduled_at", { withTimezone: true }),
    rescheduleCount: integer("reschedule_count").notNull().default(0),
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
      sql`${t.channel} IN ('whatsapp','phone_ai','staff','portal','direct')`,
    ),
    // 0119: 'whatsapp' only on rows from before WhatsApp went (ADR-0002).
    check(
      "appointments_no_new_whatsapp",
      sql`${t.channel} <> 'whatsapp' OR ${t.createdAt} < TIMESTAMPTZ '2026-10-27 00:00:00+02'`,
    ),
    check("appointments_range_check", sql`${t.endsAt} > ${t.startsAt}`),
    check("appointments_modality_check", sql`${t.modality} IN ('office','video')`),
  ],
);

// Single-use pre-visit intake token (0030). Non-PHI: token + appointment
// binding + expiry/usage. The submitted answers are PHI and live in
// tier2.intake_responses. One live token per appointment.
export const intakeTokens = tier1.table(
  "intake_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    token: text("token").notNull().unique(),
    appointmentId: uuid("appointment_id")
      .notNull()
      .references(() => appointments.id, { onDelete: "cascade" }),
    templateVersionId: uuid("template_version_id")
      .notNull()
      .references(() => formTemplateVersions.id),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    attempts: integer("attempts").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("intake_tokens_appointment_idx").on(t.appointmentId)],
);

// ── Medicines reference database (0020, docs/brief-medicines-db.md) ─────────
// Public reference data, NO PHI. SQL migration is the source of truth; the
// trigram/partial indexes live only in 0020 (not expressible or not needed
// here). Point-in-time resolution uses raw SQL (medicines/server/resolve.ts).

export const medSourceSnapshot = tier1.table(
  "med_source_snapshot",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    source: text("source").notNull(), // 'anmdmr' | 'canamed' | 'cnas'
    sourceUrl: text("source_url").notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    sha256: text("sha256").notNull(),
    bytes: integer("bytes"),
    schemaFinger: text("schema_finger"),
    status: text("status").notNull(), // fetched|parsed|applied|failed|unchanged
    rawPath: text("raw_path"),
  },
  (t) => [unique().on(t.source, t.sha256)],
);

export const medStagingRaw = tier1.table("med_staging_raw", {
  snapshotId: uuid("snapshot_id").references(() => medSourceSnapshot.id, {
    onDelete: "cascade",
  }),
  sourceRow: integer("source_row"),
  raw: jsonb("raw").notNull(),
});

export const medicines = tier1.table("medicines", {
  cimCode: text("cim_code").primaryKey(),
  commercialName: text("commercial_name").notNull(),
  dci: text("dci"),
  atcCode: text("atc_code"),
  pharmForm: text("pharm_form"),
  concentration: text("concentration"),
  package: text("package"),
  mah: text("mah"),
  appNumber: text("app_number"),
  appStatus: text("app_status"),
  rcpUrl: text("rcp_url"), // discovered from the nomenclator, never constructed (§9.2)
  prospectUrl: text("prospect_url"), // patient leaflet PDF (scraped from Detalii)
  ambalajUrl: text("ambalaj_url"), // packaging PDF (scraped from Detalii)
  producer: text("producer"),
  therapeuticAction: text("therapeutic_action"),
  prescription: text("prescription"), // PR / OTC / P-RF / …
  packageVolume: text("package_volume"),
  packageValidity: text("package_validity"),
  symBulina: text("sym_bulina"),
  symDiez: text("sym_diez"),
  symStea: text("sym_stea"),
  symTriunghi: text("sym_triunghi"),
  symDreptunghi: text("sym_dreptunghi"),
  regType: text("reg_type"), // tip înregistrare (scraped)
  firstSeenAt: timestamp("first_seen_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  active: boolean("active").notNull().default(true),
});

export const medicinePrices = tier1.table(
  "medicine_prices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cimCode: text("cim_code")
      .notNull()
      .references(() => medicines.cimCode),
    priceProducer: numeric("price_producer", { precision: 12, scale: 4 }),
    priceWholesale: numeric("price_wholesale", { precision: 12, scale: 4 }),
    priceRetail: numeric("price_retail", { precision: 12, scale: 4 }),
    validFrom: date("valid_from").notNull(),
    validTo: date("valid_to"), // NULL = current
    snapshotId: uuid("snapshot_id").references(() => medSourceSnapshot.id),
  },
  (t) => [uniqueIndex("medicine_prices_cim_valid_idx").on(t.cimCode, t.validFrom)],
);

export const medicineReimbursement = tier1.table(
  "medicine_reimbursement",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cimCode: text("cim_code")
      .notNull()
      .references(() => medicines.cimCode),
    sublist: text("sublist").notNull(), // A|B|C1|C2|C3|D|E1|E2
    referencePrice: numeric("reference_price", { precision: 12, scale: 4 }),
    copayPercent: numeric("copay_percent", { precision: 5, scale: 2 }),
    validFrom: date("valid_from").notNull(),
    validTo: date("valid_to"),
    snapshotId: uuid("snapshot_id").references(() => medSourceSnapshot.id),
  },
  (t) => [
    uniqueIndex("medicine_reimbursement_cim_sublist_valid_idx").on(
      t.cimCode,
      t.sublist,
      t.validFrom,
    ),
  ],
);

// Supplements are a SEPARATE entity (§8): deliberately no FK to medicines,
// never returned by medicine autocomplete, never prescribable.
export const supplements = tier1.table("supplements", {
  id: uuid("id").primaryKey().defaultRandom(),
  notifNumber: text("notif_number"),
  notifSeries: text("notif_series"),
  productName: text("product_name").notNull(),
  holder: text("holder"),
  authority: text("authority").notNull(),
  ordinance: text("ordinance"),
  notifYear: integer("notif_year"),
  sourceSnapshotId: uuid("source_snapshot_id").references(
    () => medSourceSnapshot.id,
  ),
  active: boolean("active").notNull().default(true),
  dataQuality: text("data_quality").notNull().default("low"),
});

export const medSyncRun = tier1.table("med_sync_run", {
  id: uuid("id").primaryKey().defaultRandom(),
  source: text("source").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  outcome: text("outcome"), // unchanged|applied|escalated|failed|source_unavailable
  rowsIn: integer("rows_in"),
  rowsAdded: integer("rows_added"),
  rowsChanged: integer("rows_changed"),
  rowsRemoved: integer("rows_removed"),
  error: text("error"),
});

export const medSyncAnomaly = tier1.table("med_sync_anomaly", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: uuid("run_id").references(() => medSyncRun.id),
  kind: text("kind").notNull(),
  payload: jsonb("payload").notNull(),
  resolved: boolean("resolved").notNull().default(false),
  resolution: jsonb("resolution"),
  resolvedBy: text("resolved_by"),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// Anonymous prescription aggregate (0021): cim × month × count, maintained
// by the confirm flow. The medicines sync reads THIS, never tier2 (§11).
export const medicinePrescriptionStats = tier1.table(
  "medicine_prescription_stats",
  {
    cimCode: text("cim_code")
      .notNull()
      .references(() => medicines.cimCode),
    month: date("month").notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.cimCode, t.month] })],
);

// RCP (SmPC) documents (0022) — verbatim §4.5 retrieval only, NEVER
// interpreted, no LLM in the path (§9). superseded_at NULL = current version.
export const medicineRcp = tier1.table(
  "medicine_rcp",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cimCode: text("cim_code")
      .notNull()
      .references(() => medicines.cimCode),
    rcpUrl: text("rcp_url").notNull(),
    rcpVersion: date("rcp_version").notNull(),
    sha256: text("sha256").notNull(),
    rawPath: text("raw_path").notNull(),
    fullText: text("full_text"),
    section45: text("section_4_5"),
    sliceOk: boolean("slice_ok").notNull().default(false),
    fetchedAt: timestamp("fetched_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    supersededAt: timestamp("superseded_at", { withTimezone: true }),
  },
  (t) => [unique().on(t.cimCode, t.sha256)],
);

// Specialty ranking hint (0023) — SUGGESTION ONLY, never a filter (§7.3-7.4,
// §2.8/§2.10). Seeded from ATC; reorders search, never restricts it.
export const medicineSpecialtyHint = tier1.table(
  "medicine_specialty_hint",
  {
    cimCode: text("cim_code")
      .notNull()
      .references(() => medicines.cimCode),
    specialty: text("specialty").notNull(),
    weight: numeric("weight", { precision: 4, scale: 3 }).notNull().default("0.5"),
    derivedFrom: text("derived_from").notNull(), // atc_heuristic | usage | manual
  },
  (t) => [primaryKey({ columns: [t.cimCode, t.specialty] })],
);

// Per-practice formulary (0023). physician_id NULL = practice-wide; set =
// personal. Uniqueness is enforced by two partial indexes in the migration.
export const practiceFormulary = tier1.table("practice_formulary", {
  id: uuid("id").primaryKey().defaultRandom(),
  practiceId: uuid("practice_id").notNull(),
  cimCode: text("cim_code")
    .notNull()
    .references(() => medicines.cimCode),
  physicianId: uuid("physician_id"),
  pinned: boolean("pinned").notNull().default(false),
  useCount: integer("use_count").notNull().default(0),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
});

// Doctor-facing assistant per-member config (0037, TASK-099) — non-PHI.
export const assistantConfig = tier1.table("assistant_config", {
  memberId: uuid("member_id").primaryKey(),
  assistantName: varchar("assistant_name", { length: 40 })
    .notNull()
    .default("NeuralMed"),
  voiceId: varchar("voice_id", { length: 64 }),
  activationMode: varchar("activation_mode", { length: 20 })
    .notNull()
    .default("push_to_talk"),
  spokenPhi: boolean("spoken_phi").notNull().default(false),
  // How the assistant addresses the doctor (0055) — stated, never inferred.
  honorific: varchar("honorific", { length: 10 }).notNull().default("none"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// Per-member notification routing (0054) — non-PHI. One jsonb blob per
// member: which notification types reach which channels (in-app/push/spoken).
// Read and written whole; defaults live in code (features/notifications/types).
export const notificationPrefs = tier1.table("notification_prefs", {
  memberId: uuid("member_id").primaryKey(),
  prefs: jsonb("prefs").notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// Assistant voice catalog (0049) — platform reference data managed by the
// superAdmin; assistant_config.voice_id references voice_id here.
export const voices = tier1.table("voices", {
  id: uuid("id").primaryKey().defaultRandom(),
  voiceId: varchar("voice_id", { length: 64 }).notNull().unique(),
  name: varchar("name", { length: 80 }).notNull(),
  gender: varchar("gender", { length: 10 }).notNull(),
  description: varchar("description", { length: 255 }).notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Cabinet telephony (0051). The cabinet's own line stays at its carrier and
// forwards on no-answer to twilio_number, which we provision — so the AI is
// structurally a fallback, never the primary line (brief Invariant #1).
// `To` is the only identifier Romanian carriers deliver reliably, hence one
// dedicated number per cabinet.
export const cabinetTelephony = tier1.table("cabinet_telephony", {
  practiceId: uuid("practice_id")
    .primaryKey()
    .references(() => practices.id, { onDelete: "cascade" }),
  realPhone: varchar("real_phone", { length: 32 }),
  twilioNumber: varchar("twilio_number", { length: 32 }).unique(),
  twilioNumberSid: text("twilio_number_sid"),
  carrier: varchar("carrier", { length: 16 }),
  forwardingVerified: boolean("forwarding_verified").notNull().default(false),
  aiReceptionEnabled: boolean("ai_reception_enabled").notNull().default(false),
  noAnswerSeconds: integer("no_answer_seconds").notNull().default(10),
  agentVoiceId: text("agent_voice_id"),
  greetingName: varchar("greeting_name", { length: 120 }),
  // 0099: live transfer target (the assistant's mobile); null = take a message.
  transferPhone: varchar("transfer_phone", { length: 32 }),
  ...timestamps,
});

// Reception session log (0051) — tier1/non-PHI by construction: the caller id
// is hashed and the outcome is a closed enum. Raw transcripts are PHI and do
// not live here.
export const receptionSession = tier1.table("reception_session", {
  id: uuid("id").primaryKey().defaultRandom(),
  practiceId: uuid("practice_id")
    .notNull()
    .references(() => practices.id, { onDelete: "cascade" }),
  channel: varchar("channel", { length: 10 }).notNull(),
  fromHash: char("from_hash", { length: 64 }),
  channelRef: varchar("channel_ref", { length: 64 }),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  outcome: varchar("outcome", { length: 24 }),
  actionRef: uuid("action_ref"),
  transcriptRef: text("transcript_ref"),
  ...timestamps,
});

// Staged calendar actions (0051). A write tool stages here and returns a
// summary; nothing reaches tier1.appointments until commit_action re-reads
// this row with patient_confirmed. Structural enforcement of Invariant #3 —
// with one-step write tools a model that skipped the read-back still wrote.
export const stagedAction = tier1.table("staged_action", {
  id: uuid("id").primaryKey().defaultRandom(),
  practiceId: uuid("practice_id")
    .notNull()
    .references(() => practices.id, { onDelete: "cascade" }),
  sessionId: uuid("session_id").references(() => receptionSession.id, {
    onDelete: "cascade",
  }),
  kind: varchar("kind", { length: 16 }).notNull(),
  payload: jsonb("payload").notNull(),
  summary: text("summary").notNull(),
  patientPhoneHash: char("patient_phone_hash", { length: 64 }).notNull(),
  committedAt: timestamp("committed_at", { withTimezone: true }),
  appointmentId: uuid("appointment_id"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Web Push (VAPID) subscription endpoints (0034, TASK-063) — tier1, non-PHI.
// One row per (member, device endpoint); payloads are content-minimal.
export const pushSubscriptions = tier1.table("push_subscriptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  memberId: uuid("member_id")
    .notNull()
    .references(() => members.id, { onDelete: "cascade" }),
  endpoint: text("endpoint").notNull().unique(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// ---------------------------------------------------------------------------
// Controlled terminology and the specialty catalogue (0059) — W1 foundations.
// Spec: docs/patient-record-implementation-en.md §3.1, §3.7, §4.
// ---------------------------------------------------------------------------

// The Romanian medical specialty catalogue. ⚠️ The seeded list reflects the
// established structure, not a legally certified extract, and is amended by
// ministerial order — verify against the Ministry of Health nomenclature
// before go-live (spec :1042).
export const specialty = tier1.table("specialty", {
  code: text("code").primaryKey(),
  nameRo: text("name_ro").notNull(),
  nameEn: text("name_en"),
  category: text("category").notNull(),
  parentCode: text("parent_code").references((): AnyPgColumn => specialty.code),
  isPediatric: boolean("is_pediatric").notNull().default(false),
  cnasCode: text("cnas_code"),
  // No FK yet: specialty templates arrive in W6 (see 0059).
  defaultTemplateId: uuid("default_template_id"),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Telemedicina (0145, #253): one Teleconsultație's call — the Whereby room
// (host_room_url is the doctor's, server-only), the milestones and incidents.
export const teleconsultSessions = tier1.table("teleconsult_sessions", {
  appointmentId: uuid("appointment_id")
    .primaryKey()
    .references(() => appointments.id, { onDelete: "cascade" }),
  practiceId: uuid("practice_id")
    .notNull()
    .references(() => practices.id, { onDelete: "cascade" }),
  provider: text("provider").notNull(),
  meetingId: text("meeting_id"),
  roomUrl: text("room_url"),
  hostRoomUrl: text("host_room_url"),
  roomEndsAt: timestamp("room_ends_at", { withTimezone: true }).notNull(),
  patientArrivedAt: timestamp("patient_arrived_at", { withTimezone: true }),
  patientLastSeenAt: timestamp("patient_last_seen_at", { withTimezone: true }),
  doctorJoinedAt: timestamp("doctor_joined_at", { withTimezone: true }),
  admittedAt: timestamp("admitted_at", { withTimezone: true }),
  identityVerifiedAt: timestamp("identity_verified_at", { withTimezone: true }),
  identityVerifiedBy: uuid("identity_verified_by"),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  incidents: jsonb("incidents").notNull().default([]),
  // The doctor's last quick message to the waiting patient (0146, Q-C5): a key, never free text.
  doctorMessage: text("doctor_message"),
  doctorMessageAt: timestamp("doctor_message_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Telemedicina (0147, #256): how a Teleconsultație ended, once per appointment.
export const teleconsultOutcomes = tier1.table("teleconsult_outcomes", {
  appointmentId: uuid("appointment_id")
    .primaryKey()
    .references(() => appointments.id, { onDelete: "cascade" }),
  practiceId: uuid("practice_id")
    .notNull()
    .references(() => practices.id, { onDelete: "cascade" }),
  outcome: text("outcome").notNull(),
  decidedBy: uuid("decided_by"),
  decidedAt: timestamp("decided_at", { withTimezone: true }).notNull().defaultNow(),
});

// Telemedicina (0148, #256): «Nu s-a ținut», answered by the cabinet, decided by the Platform.
export const teleconsultReports = tier1.table("teleconsult_reports", {
  appointmentId: uuid("appointment_id")
    .primaryKey()
    .references(() => appointments.id, { onDelete: "cascade" }),
  practiceId: uuid("practice_id")
    .notNull()
    .references(() => practices.id, { onDelete: "cascade" }),
  reason: text("reason").notNull(),
  patientNote: text("patient_note"),
  reportedBy: text("reported_by").notNull(),
  reportedAt: timestamp("reported_at", { withTimezone: true }).notNull().defaultNow(),
  cabinetVersion: text("cabinet_version"),
  cabinetAnsweredBy: uuid("cabinet_answered_by"),
  cabinetAnsweredAt: timestamp("cabinet_answered_at", { withTimezone: true }),
  decision: text("decision"),
  decisionNote: text("decision_note"),
  decidedBy: text("decided_by"),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
});

// Telemedicina (0149, #254): how many chat messages a Teleconsultație has; both sides poll it.
export const teleconsultChatHeads = tier1.table("teleconsult_chat_heads", {
  appointmentId: uuid("appointment_id")
    .primaryKey()
    .references(() => appointments.id, { onDelete: "cascade" }),
  practiceId: uuid("practice_id")
    .notNull()
    .references(() => practices.id, { onDelete: "cascade" }),
  messageCount: integer("message_count").notNull().default(0),
  lastMessageAt: timestamp("last_message_at", { withTimezone: true }),
});

// Telemedicina (0143, #250): the specialties of HG 1133/2022 Anexa 1 art. 2,
// one row per catalogue code, with the Platform's two switches.
export const teleconsultSpecialties = tier1.table("teleconsult_specialties", {
  specialtyCode: text("specialty_code")
    .primaryKey()
    .references(() => specialty.code),
  hgName: text("hg_name").notNull(),
  hgLetter: text("hg_letter").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  inPersonFirst: boolean("in_person_first").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: text("updated_by"),
});

// Complementary competences (*atestate*). They drive which templates are
// OFFERED to a physician, never which are allowed.
export const competence = tier1.table("competence", {
  code: text("code").primaryKey(),
  nameRo: text("name_ro").notNull(),
  appliesTo: text("applies_to").array().notNull().default(sql`'{}'`),
  active: boolean("active").notNull().default(true),
});

// One row per controlled vocabulary (allergens, conditions, procedures, ...).
export const terminology = tier1.table("terminology", {
  code: text("code").primaryKey(),
  nameRo: text("name_ro").notNull(),
  nameEn: text("name_en"),
  codingSystem: text("coding_system"),
  allowsPracticeExtension: boolean("allows_practice_extension").notNull().default(true),
  allowsFreeText: boolean("allows_free_text").notNull().default(true),
  patientFacing: boolean("patient_facing").notNull().default(true),
});

// The shared vocabulary. TWO LABELS PER ENTRY is the point: the patient sees
// `labelPatient`, the physician sees `labelClinical`, and the STORED VALUE IS
// THE CODE — which is what makes a patient declaration and a physician record
// the same data rather than two strings about the same thing.
//
// ⚠️ `code` is IDENTITY: internal, stable, never reused. `icd10Code`,
// `atcCode` and `cimCode` are BINDINGS. Clinical rows must reference `code` —
// never an external code string — so that adopting a licensed vocabulary
// later stays an additive column plus a mapping pass (audit R8).
export const terminologyItem = tier1.table("terminology_item", {
  id: uuid("id").primaryKey().defaultRandom(),
  terminologyCode: text("terminology_code")
    .notNull()
    .references(() => terminology.code),
  code: text("code").notNull(),
  labelPatient: text("label_patient").notNull(),
  labelClinical: text("label_clinical").notNull(),
  labelEn: text("label_en"),
  synonyms: text("synonyms").array().notNull().default(sql`'{}'`),
  icd10Code: text("icd10_code"),
  atcCode: text("atc_code"),
  cimCode: text("cim_code"),
  // Allergen class hierarchy: a patient may know only "penicillin" while a
  // physician records the substance. Class-level recording is legitimate.
  parentId: uuid("parent_id").references((): AnyPgColumn => terminologyItem.id, {
    onDelete: "set null",
  }),
  category: text("category"),
  patientSelectable: boolean("patient_selectable").notNull().default(true),
  physicianSelectable: boolean("physician_selectable").notNull().default(true),
  active: boolean("active").notNull().default(true),
  version: integer("version").notNull().default(1),
  source: text("source"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Practice-added entries — extend a list without forking it. ⚠️ tier1 has no
// FORCE RLS: every query MUST scope by practiceId in the application layer.
export const practiceTerminologyItem = tier1.table("practice_terminology_item", {
  id: uuid("id").primaryKey().defaultRandom(),
  practiceId: uuid("practice_id")
    .notNull()
    .references(() => practices.id, { onDelete: "cascade" }),
  terminologyCode: text("terminology_code")
    .notNull()
    .references(() => terminology.code),
  baseItemId: uuid("base_item_id").references(() => terminologyItem.id, {
    onDelete: "set null",
  }),
  code: text("code").notNull(),
  labelPatient: text("label_patient").notNull(),
  labelClinical: text("label_clinical").notNull(),
  synonyms: text("synonyms").array().notNull().default(sql`'{}'`),
  icd10Code: text("icd10_code"),
  atcCode: text("atc_code"),
  cimCode: text("cim_code"),
  active: boolean("active").notNull().default(true),
  promotionStatus: text("promotion_status").notNull().default("local"),
  createdBy: uuid("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// The "other, specify" escape hatch. A free-text entry is logged here with an
// occurrence counter — recurrence is the signal to add it to the platform
// list. Never silently discarded, and NEVER auto-mapped to a close-enough
// code: a wrong allergen mapping is a safety event, and the lab subsystem
// already sets the house rule that a miss beats a wrong link.
export const terminologyUncoded = tier1.table("terminology_uncoded", {
  id: uuid("id").primaryKey().defaultRandom(),
  terminologyCode: text("terminology_code")
    .notNull()
    .references(() => terminology.code),
  practiceId: uuid("practice_id").references(() => practices.id, {
    onDelete: "cascade",
  }),
  rawText: text("raw_text").notNull(),
  normalisedText: text("normalised_text").notNull(),
  occurrences: integer("occurrences").notNull().default(1),
  mappedItemId: uuid("mapped_item_id").references(() => terminologyItem.id, {
    onDelete: "set null",
  }),
  status: text("status").notNull().default("unmapped"),
  firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
});

// Qualified certificates registered by a practice (0082). Metadata only —
// never key material, PINs or passwords (brief §6.1).
export const signingCredential = tier1.table("signing_credential", {
  id: uuid("id").primaryKey().defaultRandom(),
  practiceId: uuid("practice_id")
    .notNull()
    .references(() => practices.id, { onDelete: "cascade" }),
  memberId: uuid("member_id").references(() => members.id, { onDelete: "set null" }),
  purposes: text("purposes").array().notNull().default(sql`'{}'::text[]`),
  provider: varchar("provider", { length: 20 }).notNull(),
  credentialType: varchar("credential_type", { length: 10 }).notNull(),
  externalCredentialId: text("external_credential_id"),
  thumbprintSha256: varchar("thumbprint_sha256", { length: 64 }),
  certificateSerial: text("certificate_serial"),
  certificateSubject: text("certificate_subject"),
  issuer: text("issuer"),
  validFrom: date("valid_from"),
  validTo: date("valid_to"),
  cnasRegistration: jsonb("cnas_registration").notNull().default({}),
  provenAt: timestamp("proven_at", { withTimezone: true }),
  supersedesId: uuid("supersedes_id").references((): AnyPgColumn => signingCredential.id),
  status: varchar("status", { length: 10 }).notNull().default("pending"),
  // 0084: the workstation that proved possession of the key.
  deviceId: uuid("device_id").references((): AnyPgColumn => agentDevice.id, {
    onDelete: "set null",
  }),
  ...timestamps,
});

// NeuralMed agent workstations (0084, docs/cnas-agent-protocol.md). The device
// identity is an Ed25519 PUBLIC key; nothing secret lives in these tables.
export const agentDevice = tier1.table("agent_device", {
  id: uuid("id").primaryKey().defaultRandom(),
  practiceId: uuid("practice_id")
    .notNull()
    .references(() => practices.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  platform: varchar("platform", { length: 10 }).notNull(),
  publicKey: text("public_key").notNull().unique(),
  agentVersion: varchar("agent_version", { length: 32 }),
  status: varchar("status", { length: 10 }).notNull().default("active"),
  pairedBy: uuid("paired_by").references(() => members.id, { onDelete: "set null" }),
  revokedBy: uuid("revoked_by").references(() => members.id, { onDelete: "set null" }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  online: boolean("online").notNull().default(false),
  // 0085: the cabinet's CAS licence key is set on this computer (flag only).
  licenceSet: boolean("licence_set").notNull().default(false),
  ...timestamps,
});

export const agentPairingCode = tier1.table("agent_pairing_code", {
  id: uuid("id").primaryKey().defaultRandom(),
  practiceId: uuid("practice_id")
    .notNull()
    .references(() => practices.id, { onDelete: "cascade" }),
  codeHash: char("code_hash", { length: 64 }).notNull().unique(),
  createdBy: uuid("created_by").references(() => members.id, { onDelete: "set null" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  deviceId: uuid("device_id").references(() => agentDevice.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const agentDeviceCertificate = tier1.table(
  "agent_device_certificate",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    deviceId: uuid("device_id")
      .notNull()
      .references(() => agentDevice.id, { onDelete: "cascade" }),
    practiceId: uuid("practice_id")
      .notNull()
      .references(() => practices.id, { onDelete: "cascade" }),
    thumbprintSha256: char("thumbprint_sha256", { length: 64 }).notNull(),
    certificateDer: text("certificate_der").notNull(),
    subject: text("subject").notNull(),
    subjectCn: text("subject_cn"),
    issuer: text("issuer").notNull(),
    issuerCn: text("issuer_cn"),
    serial: text("serial").notNull(),
    validFrom: timestamp("valid_from", { withTimezone: true }).notNull(),
    validTo: timestamp("valid_to", { withTimezone: true }).notNull(),
    source: varchar("source", { length: 10 }).notNull(),
    tokenLabel: text("token_label"),
    seenAt: timestamp("seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.deviceId, t.thumbprintSha256)],
);

export const agentJob = tier1.table("agent_job", {
  id: uuid("id").primaryKey().defaultRandom(),
  practiceId: uuid("practice_id")
    .notNull()
    .references(() => practices.id, { onDelete: "cascade" }),
  deviceId: uuid("device_id")
    .notNull()
    .references(() => agentDevice.id, { onDelete: "cascade" }),
  requestedBy: uuid("requested_by").references(() => members.id, { onDelete: "set null" }),
  kind: varchar("kind", { length: 20 }).notNull(),
  payload: jsonb("payload").notNull().default({}),
  status: varchar("status", { length: 12 }).notNull().default("pending"),
  result: jsonb("result"),
  errorCode: varchar("error_code", { length: 32 }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  ...timestamps,
});

// Configurare recepție (0098_reception_config.sql): one global draft + the
// append-only published versions. jsonb stays untyped here; the shape is
// src/features/reception/config/schema.ts, re-validated on every read.
// 0103: the demo deployment's Twilio switches (scope 'demo'). The demo has its
// own database, so the platform keeps them here and the demo reads them over
// HTTP (GET /api/service-switches/demo).
export const platformServiceSwitch = tier1.table("platform_service_switch", {
  scope: text("scope").primaryKey(),
  voiceEnabled: boolean("voice_enabled").notNull().default(true),
  updatedBy: text("updated_by"),
  ...timestamps,
});

export const receptionConfig = tier1.table("reception_config", {
  id: smallint("id").primaryKey().default(1),
  draft: jsonb("draft").notNull().default({}),
  activeVersionId: uuid("active_version_id"),
  updatedBy: text("updated_by"),
  ...timestamps,
});

export const receptionConfigVersions = tier1.table("reception_config_versions", {
  id: uuid("id").primaryKey().defaultRandom(),
  version: integer("version").notNull().unique(),
  config: jsonb("config").notNull(),
  note: varchar("note", { length: 300 }),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Automatizări (0087_workflows.sql, docs/plans/automatizari.md). The graph
// shape lives in src/features/workflows/types.ts; jsonb here stays untyped
// so a stored graph is always re-validated on read.
export const workflows = tier1.table("workflows", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 120 }).notNull(),
  description: varchar("description", { length: 500 }),
  status: varchar("status", { length: 10 }).notNull().default("draft"),
  draftGraph: jsonb("draft_graph").notNull().default({ nodes: [], edges: [] }),
  activeVersionId: uuid("active_version_id"),
  createdBy: text("created_by").notNull(),
  updatedBy: text("updated_by").notNull(),
  ...timestamps,
});

export const workflowVersions = tier1.table(
  "workflow_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workflowId: uuid("workflow_id")
      .notNull()
      .references(() => workflows.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    graph: jsonb("graph").notNull(),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.workflowId, t.version)],
);

export const workflowTriggers = tier1.table(
  "workflow_triggers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workflowId: uuid("workflow_id")
      .notNull()
      .references(() => workflows.id, { onDelete: "cascade" }),
    versionId: uuid("version_id")
      .notNull()
      .references(() => workflowVersions.id),
    kind: varchar("kind", { length: 10 }).notNull(),
    config: jsonb("config").notNull().default({}),
    nextRunAt: timestamp("next_run_at", { withTimezone: true }),
    webhookTokenHash: char("webhook_token_hash", { length: 64 }).unique(),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("workflow_triggers_kind_idx").on(t.kind)],
);

export const workflowRuns = tier1.table(
  "workflow_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workflowId: uuid("workflow_id")
      .notNull()
      .references(() => workflows.id, { onDelete: "cascade" }),
    versionId: uuid("version_id").references(() => workflowVersions.id),
    draftGraph: jsonb("draft_graph"),
    mode: varchar("mode", { length: 4 }).notNull(),
    triggerKind: varchar("trigger_kind", { length: 10 }).notNull(),
    triggerData: jsonb("trigger_data").notNull().default({}),
    status: varchar("status", { length: 10 }).notNull().default("queued"),
    error: text("error"),
    startedBy: text("started_by"),
    // 0095: the run that started this one ("Lot", "Sub-workflow").
    parentRunId: uuid("parent_run_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("workflow_runs_workflow_idx").on(t.workflowId, t.createdAt)],
);

export const workflowRunSteps = tier1.table(
  "workflow_run_steps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runId: uuid("run_id")
      .notNull()
      .references(() => workflowRuns.id, { onDelete: "cascade" }),
    nodeId: varchar("node_id", { length: 64 }).notNull(),
    status: varchar("status", { length: 10 }).notNull(),
    attempt: smallint("attempt").notNull().default(1),
    input: jsonb("input"),
    output: jsonb("output"),
    itemCount: integer("item_count").notNull().default(0),
    error: text("error"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [unique().on(t.runId, t.nodeId)],
);

// 0095 (Automatizări, Phase B): encrypted connection secrets, approvals and
// the outreach send log.
export const workflowCredentials = tier1.table("workflow_credentials", {
  id: uuid("id").primaryKey().defaultRandom(),
  type: varchar("type", { length: 20 }).notNull(),
  name: varchar("name", { length: 80 }).notNull().unique(),
  ciphertext: text("ciphertext").notNull(),
  iv: varchar("iv", { length: 32 }).notNull(),
  keyId: varchar("key_id", { length: 16 }).notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const workflowApprovals = tier1.table(
  "workflow_approvals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workflowId: uuid("workflow_id")
      .notNull()
      .references(() => workflows.id, { onDelete: "cascade" }),
    runId: uuid("run_id")
      .notNull()
      .references(() => workflowRuns.id, { onDelete: "cascade" }),
    nodeId: varchar("node_id", { length: 64 }).notNull(),
    title: varchar("title", { length: 200 }).notNull(),
    message: text("message"),
    items: jsonb("items").notNull().default([]),
    itemCount: integer("item_count").notNull().default(0),
    status: varchar("status", { length: 10 }).notNull().default("pending"),
    decidedBy: text("decided_by"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.runId, t.nodeId)],
);

export const workflowSendLog = tier1.table(
  "workflow_send_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    channel: varchar("channel", { length: 10 }).notNull(),
    recipientHash: char("recipient_hash", { length: 64 }).notNull(),
    workflowId: uuid("workflow_id")
      .notNull()
      .references(() => workflows.id, { onDelete: "cascade" }),
    runId: uuid("run_id").references(() => workflowRuns.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("workflow_send_log_recipient_idx").on(t.workflowId, t.recipientHash, t.createdAt)],
);

// Jurnalul emailurilor (0114, ticket #68): one row per e-mail to a Pacient,
// written by the one patient sender. The recipient is masked; no content.
// Demo (0150, #95): the simulated inbox of the demo's Pacienți. Written only
// on the demo deployment (src/lib/demo/mailbox.ts).
export const demoMailbox = tier1.table(
  "demo_mailbox",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    practiceId: uuid("practice_id")
      .notNull()
      .references(() => practices.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 40 }).notNull(),
    recipient: varchar("recipient", { length: 320 }).notNull(),
    subject: text("subject").notNull(),
    html: text("html"),
    text: text("text").notNull(),
    outcome: varchar("outcome", { length: 10 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("demo_mailbox_practice_idx").on(t.practiceId, t.createdAt),
    check("demo_mailbox_outcome_check", sql`${t.outcome} IN ('sent','failed','skipped')`),
  ],
);

export const patientEmailLog = tier1.table(
  "patient_email_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: varchar("kind", { length: 40 }).notNull(),
    practiceId: uuid("practice_id")
      .notNull()
      .references(() => practices.id, { onDelete: "cascade" }),
    recipientMasked: varchar("recipient_masked", { length: 320 }).notNull(),
    outcome: varchar("outcome", { length: 10 }).notNull(),
    error: varchar("error", { length: 40 }),
    resendId: varchar("resend_id", { length: 100 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("patient_email_log_created_idx").on(t.createdAt),
    index("patient_email_log_practice_idx").on(t.practiceId, t.createdAt),
  ],
);

// Cheile de acces ale Programării (0115, ticket #71): the link in a
// Programare's e-mail to /programare/<key>. Only the SHA-256 is stored.
export const appointmentActionKeys = tier1.table(
  "appointment_action_key",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    practiceId: uuid("practice_id")
      .notNull()
      .references(() => practices.id, { onDelete: "cascade" }),
    appointmentId: uuid("appointment_id")
      .notNull()
      .references(() => appointments.id, { onDelete: "cascade" }),
    keyHash: char("key_hash", { length: 64 }).notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("appointment_action_key_appointment_idx").on(t.appointmentId)],
);

// Suport (0138, docs/plans/suport-cabinete.md): sesizări from cabinets and
// from the demo to the platform team, with their thread and screenshots.
// `number` is the sesizare's number for people (S-0042).
export const supportTickets = tier1.table(
  "support_tickets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    number: integer("number").generatedAlwaysAsIdentity().notNull().unique(),
    source: varchar("source", { length: 8 }).notNull(),
    category: varchar("category", { length: 12 }).notNull(),
    subject: varchar("subject", { length: 120 }).notNull(),
    status: varchar("status", { length: 12 }).notNull().default("new"),
    practiceId: uuid("practice_id").references(() => practices.id, { onDelete: "cascade" }),
    memberId: uuid("member_id").references(() => members.id, { onDelete: "set null" }),
    clerkUserId: varchar("clerk_user_id", { length: 64 }).notNull(),
    senderName: varchar("sender_name", { length: 160 }).notNull(),
    senderEmail: varchar("sender_email", { length: 255 }),
    demoKind: varchar("demo_kind", { length: 8 }),
    demoAccessId: uuid("demo_access_id").references(() => demoAccess.id, { onDelete: "set null" }),
    pagePath: varchar("page_path", { length: 300 }),
    userAgent: varchar("user_agent", { length: 400 }),
    appVersion: varchar("app_version", { length: 64 }),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
    cabinetReadAt: timestamp("cabinet_read_at", { withTimezone: true }),
    platformReadAt: timestamp("platform_read_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    githubIssueNumber: integer("github_issue_number"),
    githubIssueUrl: varchar("github_issue_url", { length: 300 }),
    ...timestamps,
  },
  (t) => [
    index("support_tickets_practice_idx").on(t.practiceId, t.lastMessageAt),
    index("support_tickets_sender_idx").on(t.source, t.clerkUserId, t.lastMessageAt),
    index("support_tickets_status_idx").on(t.status, t.lastMessageAt),
  ],
);

export const supportMessages = tier1.table(
  "support_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ticketId: uuid("ticket_id")
      .notNull()
      .references(() => supportTickets.id, { onDelete: "cascade" }),
    author: varchar("author", { length: 8 }).notNull(),
    authorClerkUserId: varchar("author_clerk_user_id", { length: 64 }).notNull(),
    authorName: varchar("author_name", { length: 160 }).notNull(),
    body: varchar("body", { length: 5000 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("support_messages_ticket_idx").on(t.ticketId, t.createdAt)],
);

export const supportAttachments = tier1.table(
  "support_attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ticketId: uuid("ticket_id")
      .notNull()
      .references(() => supportTickets.id, { onDelete: "cascade" }),
    messageId: uuid("message_id")
      .notNull()
      .references(() => supportMessages.id, { onDelete: "cascade" }),
    storagePath: varchar("storage_path", { length: 200 }).notNull().unique(),
    mime: varchar("mime", { length: 16 }).notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    purgedAt: timestamp("purged_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("support_attachments_ticket_idx").on(t.ticketId)],
);
