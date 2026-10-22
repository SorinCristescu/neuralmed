import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  notInArray,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { AnyPgColumn, PgTable } from "drizzle-orm/pg-core";

import {
  asDate,
  asDays,
  asList,
  asNumber,
  ConditionError,
  isRule,
  OPS_BY_TYPE,
  type ColumnType,
  type Conditions,
  type Op,
  type Rule,
} from "@/features/workflows/conditions";
import {
  billingEvents,
  cabinetTargets,
  campaignActivities,
  demoRequests,
  members,
  newsletters,
  platformDailyStats,
  platformStaff,
  practices,
  userAccounts,
} from "@/lib/db/tier1/schema";

// Data sources for workflow nodes (docs/plans/automatizari.md, step 6).
// A source is a WHITELIST: the table, the columns a workflow may read and
// filter on, and which of them are personal data. Anything not listed here
// does not exist for Automatizări. Tier2 is out of reach twice over: no
// source maps to it, and db1 (tier1_worker) has no grant on it.

export type SourceColumn = {
  key: string;
  label: string;
  type: ColumnType;
  column: AnyPgColumn | SQL;
  personal?: boolean;
  options?: { value: string; label: string }[];
};

export type DataSource = {
  key: string;
  label: string;
  description: string;
  table: PgTable;
  columns: SourceColumn[];
  defaultSort: { key: string; dir: "asc" | "desc" };
  /** Rows a workflow must never see, whatever its filters. */
  baseWhere?: SQL;
};

/** Tables that must never back a source (tested). */
export const DENYLIST = [
  "invoices",
  "appointments",
  "intake_tokens",
  "platform_push_subscriptions",
  "push_subscriptions",
  "cabinet_telephony",
];

const opts = (...pairs: [string, string][]) => pairs.map(([value, label]) => ({ value, label }));

const TIERS = opts(["starter", "Starter"], ["professional", "Professional"], ["premium", "Premium"]);
const BILLING = opts(["active", "Activ"], ["past_due", "Plată restantă"], ["grace", "Perioadă de grație"]);
const ONBOARDING = opts(
  ["created", "Date cabinet"],
  ["contact", "Adresă și contact"],
  ["team", "Echipă"],
  ["operational", "Program și servicii"],
  ["billing", "Abonament și plată"],
  ["active", "Activ"],
);

export const SOURCES: DataSource[] = [
  {
    key: "clienti",
    label: "Clienți",
    description: "Cabinetele care folosesc NeuralMed.",
    table: practices,
    defaultSort: { key: "createdAt", dir: "desc" },
    columns: [
      { key: "id", label: "Id", type: "text", column: practices.id },
      { key: "name", label: "Nume", type: "text", column: practices.name },
      { key: "specialty", label: "Specialitate", type: "text", column: practices.specialty },
      { key: "subscriptionTier", label: "Abonament", type: "enum", column: practices.subscriptionTier, options: TIERS },
      { key: "billingStatus", label: "Stare plată", type: "enum", column: practices.billingStatus, options: BILLING },
      { key: "graceUntil", label: "Grație până la", type: "date", column: practices.graceUntil },
      { key: "onboardingState", label: "Configurare", type: "enum", column: practices.onboardingState, options: ONBOARDING },
      { key: "cnasContracted", label: "Contract CNAS", type: "boolean", column: practices.cnasContracted },
      { key: "contactEmail", label: "E-mail contact", type: "text", column: practices.contactEmail, personal: true },
      { key: "contactPhone", label: "Telefon contact", type: "text", column: practices.contactPhone, personal: true },
      { key: "city", label: "Oraș", type: "text", column: practices.city },
      { key: "county", label: "Județ", type: "text", column: practices.county },
      {
        key: "memberCount",
        label: "Membri",
        type: "number",
        column: sql<number>`(select count(*)::int from tier1.members m where m.practice_id = ${practices.id})`,
      },
      { key: "createdAt", label: "Înregistrat la", type: "date", column: practices.createdAt },
    ],
  },
  {
    key: "membri",
    label: "Membri",
    description: "Medicii și personalul din cabinete.",
    table: members,
    defaultSort: { key: "createdAt", dir: "desc" },
    columns: [
      { key: "id", label: "Id", type: "text", column: members.id },
      { key: "practiceId", label: "Cabinet (id)", type: "text", column: members.practiceId },
      { key: "displayName", label: "Nume", type: "text", column: members.displayName, personal: true },
      {
        key: "role",
        label: "Rol",
        type: "enum",
        column: members.role,
        options: opts(["physician", "Medic"], ["assistant", "Asistent"], ["receptionist", "Recepție"], ["none", "Fără rol"]),
      },
      { key: "isAdmin", label: "Administrator", type: "boolean", column: members.isAdmin },
      { key: "specialty", label: "Specialitate", type: "text", column: members.specialty },
      { key: "createdAt", label: "Adăugat la", type: "date", column: members.createdAt },
    ],
  },
  {
    key: "utilizatori",
    label: "Utilizatori",
    description: "Conturile personalului (fără conturile pacienților din portal).",
    table: userAccounts,
    // Patient portal accounts belong to the practices' patients: never
    // reachable from a platform workflow.
    baseWhere: isNull(userAccounts.patientRef),
    defaultSort: { key: "createdAt", dir: "desc" },
    columns: [
      { key: "id", label: "Id", type: "text", column: userAccounts.id },
      { key: "fullName", label: "Nume", type: "text", column: userAccounts.fullName, personal: true },
      { key: "email", label: "E-mail", type: "text", column: userAccounts.email, personal: true },
      { key: "phone", label: "Telefon", type: "text", column: userAccounts.phone, personal: true },
      {
        key: "status",
        label: "Stare",
        type: "enum",
        column: userAccounts.status,
        options: opts(["active", "Activ"], ["invited", "Invitat"], ["suspended", "Suspendat"], ["deactivated", "Dezactivat"]),
      },
      { key: "contactConsent", label: "Acord de contact", type: "boolean", column: userAccounts.contactConsent },
      { key: "createdAt", label: "Creat la", type: "date", column: userAccounts.createdAt },
    ],
  },
  {
    key: "newsletter",
    label: "Newsletter",
    description: "Abonații la newsletter.",
    table: newsletters,
    defaultSort: { key: "createdAt", dir: "desc" },
    columns: [
      { key: "id", label: "Id", type: "text", column: newsletters.id },
      { key: "email", label: "E-mail", type: "text", column: newsletters.email, personal: true },
      { key: "lang", label: "Limbă", type: "enum", column: newsletters.lang, options: opts(["ro", "Română"], ["en", "Engleză"]) },
      { key: "source", label: "Sursă", type: "text", column: newsletters.source },
      { key: "createdAt", label: "Abonat la", type: "date", column: newsletters.createdAt },
      { key: "unsubscribedAt", label: "Dezabonat la", type: "date", column: newsletters.unsubscribedAt },
    ],
  },
  {
    key: "cereri_demo",
    label: "Cereri demo",
    description: "Cererile de demonstrație de pe site.",
    table: demoRequests,
    defaultSort: { key: "createdAt", dir: "desc" },
    columns: [
      { key: "id", label: "Id", type: "text", column: demoRequests.id },
      { key: "practiceName", label: "Cabinet", type: "text", column: demoRequests.practiceName },
      { key: "contactName", label: "Persoană de contact", type: "text", column: demoRequests.contactName, personal: true },
      { key: "email", label: "E-mail", type: "text", column: demoRequests.email, personal: true },
      { key: "phone", label: "Telefon", type: "text", column: demoRequests.phone, personal: true },
      { key: "city", label: "Oraș", type: "text", column: demoRequests.city },
      {
        key: "demoType",
        label: "Tip demo",
        type: "enum",
        column: demoRequests.demoType,
        options: opts(["link", "Doar link"], ["online", "Online"], ["onsite", "La cabinet"]),
      },
      { key: "address", label: "Adresa cabinetului", type: "text", column: demoRequests.address, personal: true },
      { key: "message", label: "Mesaj", type: "text", column: demoRequests.message, personal: true },
      {
        key: "status",
        label: "Stare",
        type: "enum",
        column: demoRequests.status,
        options: opts(["new", "Nouă"], ["confirmed", "Confirmată"], ["done", "Încheiată"], ["cancelled", "Anulată"]),
      },
      { key: "createdAt", label: "Primită la", type: "date", column: demoRequests.createdAt },
    ],
  },
  {
    key: "lista_cold",
    label: "Listă cold",
    description: "Cabinetele prospectate (Campanii).",
    table: cabinetTargets,
    defaultSort: { key: "createdAt", dir: "desc" },
    columns: [
      { key: "id", label: "Id", type: "text", column: cabinetTargets.id },
      { key: "denumire", label: "Denumire", type: "text", column: cabinetTargets.denumire },
      { key: "cui", label: "CUI", type: "text", column: cabinetTargets.cui },
      { key: "specialitate", label: "Specialitate", type: "text", column: cabinetTargets.specialitate },
      { key: "judet", label: "Județ", type: "text", column: cabinetTargets.judet },
      { key: "oras", label: "Oraș", type: "text", column: cabinetTargets.oras },
      { key: "telefonReceptie", label: "Telefon recepție", type: "text", column: cabinetTargets.telefonReceptie },
      { key: "emailCabinet", label: "E-mail cabinet", type: "text", column: cabinetTargets.emailCabinet },
      { key: "inContractCnas", label: "Contract CNAS", type: "boolean", column: cabinetTargets.inContractCnas },
      { key: "sursa", label: "Sursă", type: "text", column: cabinetTargets.sursa },
      {
        key: "status",
        label: "Stare",
        type: "enum",
        column: cabinetTargets.status,
        options: opts(
          ["identificat", "Identificat"],
          ["calificat", "Calificat"],
          ["contactat", "Contactat"],
          ["demo_programat", "Demo programat"],
          ["pilot", "Pilot"],
          ["client", "Client"],
          ["respins", "Respins"],
          ["inactiv", "Inactiv"],
        ),
      },
      { key: "createdAt", label: "Adăugat la", type: "date", column: cabinetTargets.createdAt },
    ],
  },
  {
    key: "activitate_campanii",
    label: "Activitate campanii",
    description: "Contactele înregistrate cu cabinetele prospectate.",
    table: campaignActivities,
    defaultSort: { key: "createdAt", dir: "desc" },
    columns: [
      { key: "id", label: "Id", type: "text", column: campaignActivities.id },
      { key: "targetId", label: "Cabinet prospectat (id)", type: "text", column: campaignActivities.targetId },
      {
        key: "kind",
        label: "Tip",
        type: "enum",
        column: campaignActivities.kind,
        options: opts(["nota", "Notă"], ["apel", "Apel"], ["email", "E-mail"], ["intalnire", "Întâlnire"], ["demo", "Demo"], ["status", "Stare"]),
      },
      { key: "summary", label: "Rezumat", type: "text", column: campaignActivities.summary },
      { key: "actor", label: "Cine", type: "text", column: campaignActivities.actor },
      { key: "createdAt", label: "La", type: "date", column: campaignActivities.createdAt },
    ],
  },
  {
    key: "evenimente_facturare",
    label: "Evenimente facturare",
    description: "Schimbările de abonament și plată venite de la Stripe.",
    table: billingEvents,
    defaultSort: { key: "createdAt", dir: "desc" },
    columns: [
      { key: "id", label: "Id", type: "text", column: billingEvents.id },
      { key: "practiceId", label: "Cabinet (id)", type: "text", column: billingEvents.practiceId },
      { key: "stripeEventType", label: "Eveniment", type: "text", column: billingEvents.stripeEventType },
      { key: "subscriptionTier", label: "Abonament", type: "enum", column: billingEvents.subscriptionTier, options: TIERS },
      { key: "billingStatus", label: "Stare plată", type: "enum", column: billingEvents.billingStatus, options: BILLING },
      { key: "createdAt", label: "La", type: "date", column: billingEvents.createdAt },
    ],
  },
  {
    key: "activitate_zilnica",
    label: "Activitate zilnică",
    description: "Consultații confirmate pe zi, per cabinet (doar numere).",
    table: platformDailyStats,
    defaultSort: { key: "day", dir: "desc" },
    columns: [
      { key: "day", label: "Zi", type: "date", column: platformDailyStats.day },
      { key: "practiceId", label: "Cabinet (id)", type: "text", column: platformDailyStats.practiceId },
      { key: "confirmedNotes", label: "Consultații confirmate", type: "number", column: platformDailyStats.confirmedNotes },
    ],
  },
  {
    key: "echipa",
    label: "Echipa",
    description: "Colegii din echipa platformei.",
    table: platformStaff,
    defaultSort: { key: "createdAt", dir: "desc" },
    columns: [
      { key: "id", label: "Id", type: "text", column: platformStaff.id },
      { key: "email", label: "E-mail", type: "text", column: platformStaff.email, personal: true },
      {
        key: "platformRole",
        label: "Rol",
        type: "enum",
        column: platformStaff.platformRole,
        options: opts(["marketer", "Marketing"], ["sales", "Vânzări"], ["financial", "Financiar"]),
      },
      {
        key: "status",
        label: "Stare",
        type: "enum",
        column: platformStaff.status,
        options: opts(["invited", "Invitat"], ["active", "Activ"], ["suspended", "Suspendat"]),
      },
      { key: "createdAt", label: "Adăugat la", type: "date", column: platformStaff.createdAt },
    ],
  },
];

const BY_KEY = new Map(SOURCES.map((s) => [s.key, s]));

export function getSource(key: string): DataSource | undefined {
  return BY_KEY.get(key);
}

export function columnOf(source: DataSource, key: string): SourceColumn {
  const c = source.columns.find((x) => x.key === key);
  if (!c) throw new ConditionError(`${source.label}: coloana „${key}” nu există.`);
  return c;
}

// timestamp columns bind a Date; `date` columns (mode "string") bind yyyy-mm-dd.
function dateValue(col: AnyPgColumn | SQL, d: Date): Date | string {
  const kind = (col as { columnType?: string }).columnType;
  return kind === "PgDateString" ? d.toISOString().slice(0, 10) : d;
}

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (m) => `\\${m}`);
}

function ruleToSql(source: DataSource, rule: Rule, now: Date): SQL {
  const c = columnOf(source, rule.column);
  const allowed = OPS_BY_TYPE[c.type] as readonly Op[];
  if (!allowed.includes(rule.op)) {
    throw new ConditionError(`${c.label}: operatorul „${rule.op}” nu se potrivește coloanei.`);
  }
  // Computed columns (SQL) work in every operator at runtime; drizzle's
  // overloads just can't take the union, hence the cast.
  const col = c.column as AnyPgColumn;
  const v = rule.value;
  const scalar = () => (c.type === "number" ? asNumber(v) : String(v ?? ""));
  const daysAgo = () => new Date(now.getTime() - asDays(v) * 86_400_000);
  switch (rule.op) {
    case "eq":
      return eq(col, scalar());
    case "neq":
      return ne(col, scalar());
    case "contains":
      return ilike(col, `%${escapeLike(String(v ?? ""))}%`);
    case "starts_with":
      return ilike(col, `${escapeLike(String(v ?? ""))}%`);
    case "in":
    case "not_in": {
      const list = asList(v).map(String);
      if (list.length === 0) throw new ConditionError(`${c.label}: lista de valori e goală.`);
      return rule.op === "in" ? inArray(col, list) : notInArray(col, list);
    }
    case "empty":
      return isNull(col);
    case "not_empty":
      return isNotNull(col);
    case "gt":
      return gt(col, asNumber(v));
    case "gte":
      return gte(col, asNumber(v));
    case "lt":
      return lt(col, asNumber(v));
    case "lte":
      return lte(col, asNumber(v));
    case "before":
      return lt(col, dateValue(col, asDate(v)));
    case "after":
      return gt(col, dateValue(col, asDate(v)));
    case "within_last_days":
      return gte(col, dateValue(col, daysAgo()));
    case "older_than_days":
      return lt(col, dateValue(col, daysAgo()));
    case "is_true":
      return eq(col, true);
    case "is_false":
      return eq(col, false);
  }
}

/** Structured conditions → a parameterized WHERE. Unknown columns throw. */
export function buildWhere(source: DataSource, conditions: Conditions, now: Date): SQL | undefined {
  const walk = (group: Conditions): SQL | undefined => {
    const parts = group.rules
      .map((r) => (isRule(r) ? ruleToSql(source, r, now) : walk(r)))
      .filter((p): p is SQL => p !== undefined);
    if (parts.length === 0) return undefined;
    return group.combinator === "and" ? and(...parts) : or(...parts);
  };
  return walk(conditions);
}

export function orderOf(source: DataSource, sort?: { key: string; dir: "asc" | "desc" }): SQL {
  const s = sort ?? source.defaultSort;
  const c = columnOf(source, s.key);
  return s.dir === "asc" ? asc(c.column as AnyPgColumn) : desc(c.column as AnyPgColumn);
}

/** The select list: every whitelisted column, under its key. */
export function selection(source: DataSource): Record<string, AnyPgColumn | SQL> {
  return Object.fromEntries(source.columns.map((c) => [c.key, c.column]));
}

/** Rows become plain JSON items (dates as ISO text). */
export function rowToItem(row: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(row).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v]),
  );
}
