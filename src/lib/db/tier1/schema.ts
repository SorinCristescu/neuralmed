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

// Mirrors db/migrations/0002_tier1_core.sql. SQL migrations are the source
// of truth (SQL-first, applied by CI/psql — never drizzle push); this schema
// exists for typed queries.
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
    role: varchar("role", { length: 20 }).notNull(),
    displayName: varchar("display_name", { length: 255 }).notNull(),
    specialty: varchar("specialty", { length: 100 }),
    ...timestamps,
  },
  (t) => [
    unique().on(t.practiceId, t.clerkUserId),
    index("members_practice_idx").on(t.practiceId),
    check("members_role_check", sql`${t.role} IN ('physician','assistant','admin')`),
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
