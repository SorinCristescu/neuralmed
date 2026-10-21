import { createHash } from "node:crypto";

import { getTableColumns, sql, type SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";

// node --env-file-if-exists=.env.local --import tsx scripts/docs/seed-platform.ts
//
// Fills the DEMO database with FICTIONAL platform-level data so the 13
// Documentație shots of /platform/* (scripts/docs/ecrane/platforma.ts) show
// realistic content and no real business data (docs/plans/documentatie-capturi.md §4).
//
// Safety:
//   - refuses, before any connection, unless every DATABASE_URL_* in the
//     environment points at the demo Supabase project and none at production;
//   - every row it writes has a fixed id starting with FIXTURE_PREFIX, and it
//     only ever updates or deletes rows with such an id. Visitors' demo
//     cabinets (practices.demo_owner set) and the reference data loaded from
//     production are never touched;
//   - idempotent: a re-run upserts the same rows (restoring anything a capture
//     session changed) and removes fixture rows a previous version created.
//
// Writes tier1 only (as tier1_worker). Nothing in tier2 or audit.

// Same values as scripts/demo/setup.ts (not imported: that file runs its
// setup on import).
const DEMO_REF = "pbwtfqwztsqeqxikpgge";
const PROD_REFS = ["tckhftermzbfttpnyxhx"];

function assertDemoDatabase(): void {
  const prodRefs = [
    ...PROD_REFS,
    ...(process.env.PROD_SUPABASE_REFS ?? "").split(",").map((s) => s.trim()),
  ].filter(Boolean);
  if (!process.env.DATABASE_URL_TIER1) throw new Error("Refuz: DATABASE_URL_TIER1 lipsește (rulați cu --env-file-if-exists=.env.local).");
  const urls = Object.entries(process.env).filter(([k]) => k.startsWith("DATABASE_URL"));
  for (const [key, value = ""] of urls) {
    if (prodRefs.some((ref) => value.includes(ref))) throw new Error(`Refuz: ${key} indică baza de date de PRODUCȚIE.`);
    if (!value.includes(DEMO_REF)) throw new Error(`Refuz: ${key} nu indică proiectul demo (${DEMO_REF}).`);
  }
}

// ── Fixture ids ────────────────────────────────────────────────────────────
// d0c5e0de-TTTT-4000-8000-NNNNNNNNNNNN: TTTT = table, N = row. Valid v4-shaped
// UUIDs (the server actions validate ids with z.uuid()).
const FIXTURE_PREFIX = "d0c5e0de-";
const T = {
  practice: 1,
  member: 2,
  account: 3,
  link: 4,
  patientRef: 5,
  staff: 6,
  target: 7,
  activity: 8,
  optOut: 9,
  demoRequest: 10,
  demoAccess: 11,
  newsletter: 12,
  billingEvent: 13,
  anomaly: 14,
  template: 15,
  snapshot: 16,
} as const;
const fid = (table: number, n: number) =>
  `${FIXTURE_PREFIX}${table.toString(16).padStart(4, "0")}-4000-8000-${n.toString(16).padStart(12, "0")}`;

// "org_" + 27 alphanumerics: counts as a real cabinet (features/platform/realPractices.ts).
const orgId = (n: number) => `org_ExempluDocs${String(n).padStart(16, "0")}`;
const phone = (n: number) => `+40700000${String(n).padStart(3, "0")}`;
const DAY = 86_400_000;
const now = Date.now();
const ago = (days: number, hours = 0) => new Date(now - days * DAY - hours * 3_600_000);
const ahead = (days: number) => new Date(now + days * DAY);
const isoDate = (d: Date) => d.toISOString().slice(0, 10);

// ── Data ───────────────────────────────────────────────────────────────────

type Telephony = { number: boolean; verified: boolean; enabled: boolean; carrier: string } | null;

// Order = Clienți order (newest first): #1 is the client the shots open.
const CLIENTS: {
  name: string;
  specialty: string;
  city: string;
  county: string;
  postal: string;
  state: "created" | "contact" | "team" | "operational" | "active";
  tier: "starter" | "professional" | "premium";
  billing: "active" | "past_due" | "grace";
  graceDays?: number;
  createdDaysAgo: number;
  stripe: boolean;
  telephony: Telephony;
  team: { name: string; role: "physician" | "assistant" | "receptionist"; admin?: boolean; specialty?: string }[];
}[] = [
  {
    name: "Cabinet Exemplu Cardio Cluj",
    specialty: "cardiologie",
    city: "Cluj-Napoca",
    county: "Cluj",
    postal: "400001",
    state: "active",
    tier: "premium",
    billing: "active",
    createdDaysAgo: 1,
    stripe: true,
    // Step 1 done, step 2 done, step 3 pending: the mix the shot shows.
    telephony: { number: true, verified: true, enabled: false, carrier: "orange" },
    team: [
      { name: "Dr. Ana Exemplu", role: "physician", admin: true, specialty: "cardiologie" },
      { name: "Dr. Mihai Model", role: "physician", specialty: "cardiologie" },
      { name: "Elena Fictiv", role: "assistant" },
      { name: "Ioana Test", role: "receptionist" },
    ],
  },
  {
    name: "Centrul Medical Fictiv Timișoara",
    specialty: "dermatovenerologie",
    city: "Timișoara",
    county: "Timiș",
    postal: "300001",
    state: "team",
    tier: "professional",
    billing: "active",
    createdDaysAgo: 3,
    stripe: true,
    telephony: null,
    team: [{ name: "Dr. Corina Fictiv", role: "physician", admin: true, specialty: "dermatovenerologie" }],
  },
  {
    name: "Cabinet Exemplu Pediatrie Brașov",
    specialty: "pediatrie",
    city: "Brașov",
    county: "Brașov",
    postal: "500001",
    state: "operational",
    tier: "starter",
    billing: "active",
    createdDaysAgo: 4,
    stripe: true,
    telephony: { number: true, verified: false, enabled: false, carrier: "vodafone" },
    team: [
      { name: "Dr. Vlad Exemplu", role: "physician", admin: true, specialty: "pediatrie" },
      { name: "Carmen Model", role: "receptionist" },
    ],
  },
  {
    name: "Cabinet Exemplu Neurologie Constanța",
    specialty: "neurologie",
    city: "Constanța",
    county: "Constanța",
    postal: "900001",
    state: "contact",
    tier: "starter",
    billing: "active",
    createdDaysAgo: 6,
    stripe: false,
    telephony: null,
    team: [{ name: "Dr. Radu Test", role: "physician", admin: true, specialty: "neurologie" }],
  },
  {
    name: "Clinica Model Iași",
    specialty: "medicina_familie",
    city: "Iași",
    county: "Iași",
    postal: "700001",
    state: "active",
    tier: "professional",
    billing: "past_due",
    createdDaysAgo: 24,
    stripe: true,
    telephony: { number: true, verified: true, enabled: true, carrier: "digi" },
    team: [
      { name: "Dr. Irina Model", role: "physician", admin: true, specialty: "medicina_familie" },
      { name: "Dr. Paul Exemplu", role: "physician", specialty: "medicina_familie" },
      { name: "Sorina Fictiv", role: "assistant" },
    ],
  },
  {
    name: "Clinica Exemplu Endocrinologie Sibiu",
    specialty: "endocrinologie",
    city: "Sibiu",
    county: "Sibiu",
    postal: "550001",
    state: "active",
    tier: "premium",
    billing: "grace",
    graceDays: 5,
    createdDaysAgo: 75,
    stripe: true,
    telephony: { number: true, verified: true, enabled: true, carrier: "telekom" },
    team: [
      { name: "Dr. Dana Exemplu", role: "physician", admin: true, specialty: "endocrinologie" },
      { name: "Dr. Tudor Model", role: "physician", specialty: "diabet" },
      { name: "Alina Test", role: "assistant" },
      { name: "Monica Exemplu", role: "receptionist" },
    ],
  },
];

// Patient accounts (Pacienți): [name, status, consent, client index(es)].
const ACCOUNTS: [string, "active" | "invited" | "suspended" | "deactivated", boolean, number[]][] = [
  ["Maria Exemplu", "active", true, [0]],
  ["Ion Model", "active", true, [0, 4]],
  ["Elena Fictiv", "invited", false, [0]],
  ["George Test", "active", false, [4]],
  ["Ana Demonstrație", "active", true, [5]],
  ["Radu Exemplu", "suspended", false, [5]],
  ["Cristina Model", "active", true, [2]],
  ["Vlad Fictiv", "invited", true, [4]],
  ["Irina Test", "deactivated", false, [5]],
  ["Dan Exemplu", "active", true, [0]],
  ["Lavinia Model", "active", false, [2]],
  ["Sorin Fictiv", "active", true, [4]],
];

const STAFF: [string, "marketer" | "sales" | "financial", "active" | "invited" | "suspended", number][] = [
  ["andreea.exemplu@example.com", "marketer", "active", 90],
  ["bogdan.model@example.com", "sales", "active", 60],
  ["carmen.fictiv@example.com", "financial", "active", 45],
  ["dragos.test@example.com", "sales", "invited", 2],
  ["oana.exemplu@example.com", "marketer", "suspended", 120],
];

const TARGETS: {
  denumire: string;
  cui: string;
  specialitate: string;
  judet: string;
  oras: string;
  sursa: string;
  status: "identificat" | "calificat" | "contactat" | "demo_programat" | "pilot" | "client" | "respins" | "inactiv";
  cnas: boolean | null;
  notes: string | null;
  optOut?: boolean;
}[] = [
  { denumire: "Cabinet Exemplu Oftalmologie Cluj", cui: "RO00000101", specialitate: "oftalmologie", judet: "Cluj", oras: "Cluj-Napoca", sursa: "cjas", status: "demo_programat", cnas: true, notes: "Demo online programat cu medicul titular." },
  { denumire: "Clinica Model Craiova", cui: "RO00000102", specialitate: "medicina_familie", judet: "Dolj", oras: "Craiova", sursa: "onrc", status: "contactat", cnas: true, notes: "Sunat la recepție; revenim săptămâna viitoare." },
  { denumire: "Cabinet Fictiv Ortopedie Oradea", cui: "RO00000103", specialitate: "ortopedie", judet: "Bihor", oras: "Oradea", sursa: "director_medical", status: "calificat", cnas: false, notes: null },
  { denumire: "Cabinet Exemplu ORL Galați", cui: "RO00000104", specialitate: "orl", judet: "Galați", oras: "Galați", sursa: "cjas", status: "identificat", cnas: true, notes: null },
  { denumire: "Clinica Exemplu Pneumologie Ploiești", cui: "RO00000105", specialitate: "pneumologie", judet: "Prahova", oras: "Ploiești", sursa: "manual", status: "identificat", cnas: null, notes: null },
  { denumire: "Cabinet Model Psihiatrie Arad", cui: "RO00000106", specialitate: "psihiatrie", judet: "Arad", oras: "Arad", sursa: "director_medical", status: "pilot", cnas: false, notes: "Pilot de 30 de zile, început luni." },
  { denumire: "Clinica Model Iași", cui: "RO00000107", specialitate: "medicina_familie", judet: "Iași", oras: "Iași", sursa: "cjas", status: "client", cnas: true, notes: "Devenit client." },
  { denumire: "Cabinet Fictiv Urologie Bacău", cui: "RO00000108", specialitate: "urologie", judet: "Bacău", oras: "Bacău", sursa: "onrc", status: "respins", cnas: true, notes: "Nu dorește să fie contactat.", optOut: true },
  { denumire: "Cabinet Exemplu Reumatologie Suceava", cui: "RO00000109", specialitate: "reumatologie", judet: "Suceava", oras: "Suceava", sursa: "cjas", status: "inactiv", cnas: true, notes: null },
];

// Same hash as features/platform/server/campaigns.ts (hashOptOutValue).
function optOutHash(kind: "cui", value: string): string {
  const normalized = value.trim().toLowerCase().replace(/^ro/i, "").replace(/\s/g, "");
  return createHash("sha256").update(`${kind}:${normalized}`).digest("hex");
}

// ── Helpers ────────────────────────────────────────────────────────────────

/** ON CONFLICT (id) DO UPDATE every given column from EXCLUDED. */
function excludedSet(table: PgTable, row: Record<string, unknown>): Record<string, SQL> {
  const cols = getTableColumns(table) as Record<string, { name: string }>;
  return Object.fromEntries(
    Object.keys(row)
      .filter((k) => k !== "id")
      .map((k) => [k, sql.raw(`excluded."${cols[k].name}"`)]),
  );
}

async function main() {
  assertDemoDatabase();

  // Imported only after the guard: the client reads DATABASE_URL_TIER1.
  const { db1 } = await import("@/lib/db/tier1/client");
  const s = await import("@/lib/db/tier1/schema");

  // Paranoia: a fixture id must never belong to a visitor's demo cabinet.
  const clash = (await db1.execute(sql`
    select id from tier1.practices
    where id::text like ${FIXTURE_PREFIX + "%"} and demo_owner is not null
  `)) as unknown as { id: string }[];
  if (clash.length > 0) throw new Error("Refuz: un id de fixture aparține unui cabinet demo.");

  const counts: Record<string, number> = {};

  await db1.transaction(async (tx) => {
    async function upsert<TT extends PgTable>(table: TT, rows: TT["$inferInsert"][], label: string) {
      counts[label] = rows.length;
      if (rows.length === 0) return;
      const t = table as unknown as PgTable & { id: never };
      await tx
        .insert(t)
        .values(rows as never)
        .onConflictDoUpdate({ target: t.id, set: excludedSet(table, rows[0] as Record<string, unknown>) });
    }
    /** Removes fixture rows of `table` a previous run created but this one did not. */
    async function prune(table: string, keep: string[]) {
      const ids = sql.join(keep.map((id) => sql`${id}::uuid`), sql`, `);
      await tx.execute(sql`
        delete from ${sql.raw(table)}
        where id::text like ${FIXTURE_PREFIX + "%"}
          ${keep.length ? sql`and id not in (${ids})` : sql``}
      `);
    }

    // ── Clients: practices, members, telephony, billing events ──────────
    const practiceRows = CLIENTS.map((c, i) => ({
      id: fid(T.practice, i + 1),
      clerkOrgId: orgId(i + 1),
      demoOwner: null,
      name: c.name,
      specialty: c.specialty,
      cnasContracted: i % 2 === 0,
      subscriptionTier: c.tier,
      stripeCustomerId: c.stripe ? `cus_EXEMPLU${String(i + 1).padStart(6, "0")}` : null,
      stripeSubscriptionId: c.stripe ? `sub_EXEMPLU${String(i + 1).padStart(6, "0")}` : null,
      billingStatus: c.billing,
      graceUntil: c.graceDays ? ahead(c.graceDays) : null,
      onboardingState: c.state,
      contactEmail: `receptie.${c.specialty.replace(/_/g, "-")}@example.com`,
      contactPhone: phone(100 + i + 1),
      addressLine: `Str. Exemplului nr. ${i + 1}`,
      city: c.city,
      county: c.county,
      postalCode: c.postal,
      createdAt: ago(c.createdDaysAgo),
      updatedAt: ago(0),
    }));
    await upsert(s.practices, practiceRows, "tier1.practices");
    await prune("tier1.practices", practiceRows.map((r) => r.id));

    let m = 0;
    const memberRows = CLIENTS.flatMap((c, i) =>
      c.team.map((p, j) => {
        m += 1;
        return {
          id: fid(T.member, m),
          practiceId: practiceRows[i].id,
          clerkUserId: `user_ExempluDocs${String(m).padStart(4, "0")}`,
          role: p.role,
          isAdmin: !!p.admin,
          displayName: p.name,
          specialty: p.specialty ?? null,
          parafa: p.role === "physician" ? `X${String(10000 + m)}` : null,
          createdAt: ago(c.createdDaysAgo, -j),
          updatedAt: ago(0),
        };
      }),
    );
    await upsert(s.members, memberRows, "tier1.members");
    await prune("tier1.members", memberRows.map((r) => r.id));

    // cabinet_telephony is keyed on practice_id (no id column).
    const fixturePractices = sql`(select id from tier1.practices where id::text like ${FIXTURE_PREFIX + "%"})`;
    await tx.execute(sql`delete from tier1.cabinet_telephony where practice_id in ${fixturePractices}`);
    const telephonyRows = CLIENTS.flatMap((c, i) =>
      c.telephony
        ? [
            {
              practiceId: practiceRows[i].id,
              realPhone: phone(100 + i + 1),
              twilioNumber: c.telephony.number ? phone(900 + i + 1) : null,
              twilioNumberSid: c.telephony.number ? `PNEXEMPLU${String(i + 1).padStart(6, "0")}` : null,
              carrier: c.telephony.carrier,
              forwardingVerified: c.telephony.verified,
              aiReceptionEnabled: c.telephony.enabled,
              greetingName: c.name,
            },
          ]
        : [],
    );
    if (telephonyRows.length) await tx.insert(s.cabinetTelephony).values(telephonyRows);
    counts["tier1.cabinet_telephony"] = telephonyRows.length;

    const billingRows = CLIENTS.flatMap((c, i) => {
      if (!c.stripe) return [];
      const base = (i + 1) * 10;
      const events = [
        {
          id: fid(T.billingEvent, base + 1),
          practiceId: practiceRows[i].id,
          stripeEventType: "customer.subscription.created",
          subscriptionTier: c.tier,
          billingStatus: "active",
          graceUntil: null as Date | null,
          createdAt: ago(c.createdDaysAgo),
        },
      ];
      if (c.billing !== "active") {
        events.push({
          id: fid(T.billingEvent, base + 2),
          practiceId: practiceRows[i].id,
          stripeEventType: c.billing === "grace" ? "customer.subscription.deleted" : "invoice.payment_failed",
          subscriptionTier: c.tier,
          billingStatus: c.billing,
          graceUntil: c.graceDays ? ahead(c.graceDays) : null,
          createdAt: ago(2),
        });
      }
      return events;
    });
    await upsert(s.billingEvents, billingRows, "tier1.billing_events");
    await prune("tier1.billing_events", billingRows.map((r) => r.id));

    // ── Pacienți: user accounts linked to the fixture clients ───────────
    const accountRows = ACCOUNTS.map(([fullName, status, consent], i) => {
      const [first, last] = fullName.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().split(" ");
      return {
        id: fid(T.account, i + 1),
        clerkUserId: null,
        patientRef: fid(T.patientRef, i + 1),
        fullName,
        email: status === "invited" ? null : `${first}.${last}@example.com`,
        phone: phone(200 + i + 1),
        status,
        contactConsent: consent,
        createdAt: ago(i * 3 + 1),
        updatedAt: ago(0),
      };
    });
    await upsert(s.userAccounts, accountRows, "tier1.user_accounts");
    await prune("tier1.user_accounts", accountRows.map((r) => r.id));

    let l = 0;
    const linkRows = ACCOUNTS.flatMap(([, , , clients], i) =>
      clients.map((ci) => {
        l += 1;
        return {
          id: fid(T.link, l),
          accountId: accountRows[i].id,
          practiceId: practiceRows[ci].id,
          patientRef: fid(T.patientRef, 100 * (ci + 1) + i + 1),
          createdAt: accountRows[i].createdAt,
        };
      }),
    );
    await upsert(s.userAccountLinks, linkRows, "tier1.user_account_links");
    await prune("tier1.user_account_links", linkRows.map((r) => r.id));

    // ── Echipa platformei ───────────────────────────────────────────────
    const staffRows = STAFF.map(([email, platformRole, status, daysAgo], i) => ({
      id: fid(T.staff, i + 1),
      clerkUserId: status === "invited" ? null : `user_ExempluStaff${String(i + 1).padStart(4, "0")}`,
      email,
      platformRole,
      status,
      invitedBy: "superAdmin",
      createdAt: ago(daysAgo),
      updatedAt: ago(0),
    }));
    await upsert(s.platformStaff, staffRows, "tier1.platform_staff");
    await prune("tier1.platform_staff", staffRows.map((r) => r.id));

    // ── Campanii: targets, activities, opt-out, demo requests ───────────
    const targetRows = TARGETS.map((t, i) => ({
      id: fid(T.target, i + 1),
      denumire: t.denumire,
      cui: t.cui,
      specialitate: t.specialitate,
      judet: t.judet,
      oras: t.oras,
      adresa: `Bd. Model nr. ${i + 10}`,
      telefonReceptie: phone(300 + i + 1),
      emailCabinet: `office.${String(i + 1).padStart(2, "0")}@example.com`,
      inContractCnas: t.cnas,
      sursa: t.sursa,
      status: t.status,
      notes: t.notes,
      createdAt: ago(30 - i * 2),
      updatedAt: ago(i),
    }));
    await upsert(s.cabinetTargets, targetRows, "tier1.cabinet_targets");
    await prune("tier1.cabinet_targets", targetRows.map((r) => r.id));

    // Insert-only (tier1_worker may not UPDATE/DELETE campaign_activities).
    const activityRows = [
      [0, "apel", "Apel la recepție: interesați de scribe și programări AI.", 12],
      [0, "demo", "Demo online programat.", 3],
      [1, "email", "Trimisă prezentarea pe adresa de rol a cabinetului.", 6],
      [5, "intalnire", "Întâlnire la cabinet: pilot agreat.", 8],
      [6, "status", "Status schimbat: pilot → client.", 20],
      [7, "apel", "A cerut să nu mai fie contactat; adăugat în registrul opt-out.", 15],
    ].map(([ti, kind, summary, daysAgo], i) => ({
      id: fid(T.activity, i + 1),
      targetId: targetRows[ti as number].id,
      kind: kind as string,
      summary: summary as string,
      actor: (i % 2 ? "Bogdan Model" : "Andreea Exemplu"),
      createdAt: ago(daysAgo as number),
    }));
    await tx.insert(s.campaignActivities).values(activityRows).onConflictDoNothing();
    counts["tier1.campaign_activities"] = activityRows.length;

    const optOutRows = TARGETS.flatMap((t, i) =>
      t.optOut
        ? [{ id: fid(T.optOut, i + 1), kind: "cui", valueHash: optOutHash("cui", t.cui), reason: "Cerere telefonică (exemplu)" }]
        : [],
    );
    await tx.execute(sql`
      delete from tier1.prospect_opt_outs where id::text like ${FIXTURE_PREFIX + "%"}
    `);
    for (const o of optOutRows) {
      await tx.execute(sql`
        insert into tier1.prospect_opt_outs (id, kind, value_hash, reason)
        values (${o.id}, ${o.kind}, ${o.valueHash}, ${o.reason})
        on conflict (kind, value_hash) do nothing
      `);
    }
    counts["tier1.prospect_opt_outs"] = optOutRows.length;

    const demoRows = [
      {
        id: fid(T.demoRequest, 1),
        cabinetTargetId: targetRows[0].id,
        practiceName: TARGETS[0].denumire,
        contactName: "Andrei Exemplu",
        email: "andrei.exemplu@example.com",
        phone: phone(401),
        address: null,
        city: "Cluj-Napoca",
        demoType: "online",
        preferredDates: [isoDate(ahead(2)), isoDate(ahead(3))],
        preferredSlots: ["09-12"],
        message: "Am vrea să vedem scribe-ul și recepția AI.",
        status: "confirmed",
        createdAt: ago(3),
      },
      {
        id: fid(T.demoRequest, 2),
        cabinetTargetId: null,
        practiceName: "Clinica Model București",
        contactName: "Laura Model",
        email: "laura.model@example.com",
        phone: phone(402),
        address: "Str. Exemplului nr. 20",
        city: "București",
        demoType: "onsite",
        preferredDates: [isoDate(ahead(5))],
        preferredSlots: ["12-15", "15-18"],
        message: null,
        status: "new",
        createdAt: ago(0, 2),
      },
      {
        id: fid(T.demoRequest, 3),
        cabinetTargetId: null,
        practiceName: "Cabinet Fictiv Dermatologie Pitești",
        contactName: "Cosmin Fictiv",
        email: "cosmin.fictiv@example.com",
        phone: null,
        address: null,
        city: "Pitești",
        demoType: "link",
        preferredDates: [] as string[],
        preferredSlots: [] as string[],
        message: "Doar linkul, mulțumesc.",
        status: "done",
        createdAt: ago(12),
      },
    ];
    await upsert(s.demoRequests, demoRows, "tier1.demo_requests");
    await prune("tier1.demo_requests", demoRows.map((r) => r.id));

    // No Clerk user behind these accesses (clerk_user_id NULL): nothing for
    // the demo clean-up to delete, and @example.com never receives a link.
    const accessRows = [
      {
        id: fid(T.demoAccess, 1),
        email: demoRows[0].email,
        requestId: demoRows[0].id,
        practiceName: demoRows[0].practiceName,
        contactName: demoRows[0].contactName,
        expiresAt: ahead(4),
        revokedAt: null,
        clerkUserId: null,
        clerkUserOwned: false,
        sentCount: 1,
        lastSentAt: ago(3),
        firstUsedAt: ago(2),
        lastUsedAt: ago(1),
        createdAt: ago(3),
      },
      {
        id: fid(T.demoAccess, 2),
        email: demoRows[2].email,
        requestId: demoRows[2].id,
        practiceName: demoRows[2].practiceName,
        contactName: demoRows[2].contactName,
        expiresAt: ago(5),
        revokedAt: null,
        clerkUserId: null,
        clerkUserOwned: false,
        sentCount: 2,
        lastSentAt: ago(11),
        firstUsedAt: ago(11),
        lastUsedAt: ago(9),
        createdAt: ago(12),
      },
    ];
    await upsert(s.demoAccess, accessRows, "tier1.demo_access");
    await prune("tier1.demo_access", accessRows.map((r) => r.id));

    const newsletterRows = [
      ["abonat.unu@example.com", "ro", "contact", 20, null],
      ["abonat.doi@example.com", "ro", "demo", 9, null],
      ["subscriber.three@example.com", "en", "contact", 5, null],
      ["abonat.patru@example.com", "ro", "contact", 40, 10],
    ].map(([email, lang, source, daysAgo, unsubDaysAgo], i) => ({
      id: fid(T.newsletter, i + 1),
      email: email as string,
      lang: lang as string,
      source: source as string,
      createdAt: ago(daysAgo as number),
      unsubscribedAt: unsubDaysAgo == null ? null : ago(unsubDaysAgo as number),
    }));
    await upsert(s.newsletters, newsletterRows, "tier1.newsletters");
    await prune("tier1.newsletters", newsletterRows.map((r) => r.id));

    // ── Baze de date: one open anomaly on top of the queue ──────────────
    // The demo DB already holds the nomenclator and its sync history (reference
    // tables loaded from production). This adds one fictional status_change
    // anomaly, newest, so the first row has both buttons. Its snapshotId
    // points at no snapshot: "Aplică" then fails with "No staged rows" and
    // changes nothing, rather than re-applying a real snapshot.
    const anomalyRows = [
      {
        id: fid(T.anomaly, 1),
        runId: null,
        kind: "status_change",
        payload: {
          source: "anmdmr",
          snapshotId: fid(T.snapshot, 1),
          medicines: [
            { cimCode: "W99990001", from: "activ", to: "suspendat" },
            { cimCode: "W99990002", from: "activ", to: "retras" },
          ],
          count: 2,
        },
        resolved: false,
        resolution: null,
        resolvedBy: null,
        resolvedAt: null,
        createdAt: ago(0, 1),
      },
    ];
    await upsert(s.medSyncAnomaly, anomalyRows, "tier1.med_sync_anomaly");
    await prune("tier1.med_sync_anomaly", anomalyRows.map((r) => r.id));

    // ── Șabloane: unpublished examples in the two empty groups ──────────
    // The library itself (17 published templates) is reference data. These
    // are inactive, so no cabinet is offered them.
    const templateRows = [
      {
        id: fid(T.template, 1),
        key: "exemplu_chestionar_preconsultatie",
        kind: "previsit_intake",
        name: "Chestionar pre-consultație (exemplu)",
        schema: {
          title: "Înainte de consultație",
          locale: "ro",
          fields: [
            { key: "motiv_prezentare", type: "textarea", label: "Care este motivul prezentării?", required: true },
            { key: "debut_simptome", type: "date", label: "De când aveți simptomele?", required: false },
            { key: "medicatie_curenta", type: "textarea", label: "Ce medicamente luați în prezent?", required: false },
            { key: "alergii", type: "select", label: "Aveți alergii cunoscute?", required: true, options: [
              { label: "Nu", value: "nu" },
              { label: "Da", value: "da" },
              { label: "Nu știu", value: "nu_stiu" },
            ] },
          ],
        },
        draftSchema: null,
        specialty: null,
        version: 1,
        mandatedChange: false,
        changeNote: null,
        active: false,
        createdAt: ago(4),
        updatedAt: ago(1),
      },
      {
        id: fid(T.template, 2),
        key: "exemplu_regulament_intern",
        kind: "admin_doc",
        name: "Regulament intern pentru pacienți (exemplu)",
        schema: {
          title: "Regulament intern",
          locale: "ro",
          fields: [
            { key: "sectiune_programari", type: "section", label: "Programări și întârzieri", required: false },
            { key: "luat_la_cunostinta", type: "checkbox", label: "Am citit și am înțeles regulamentul intern al cabinetului.", required: true },
          ],
        },
        draftSchema: null,
        specialty: null,
        version: 1,
        mandatedChange: false,
        changeNote: null,
        active: false,
        createdAt: ago(8),
        updatedAt: ago(2),
      },
    ];
    await upsert(s.platformFormTemplates, templateRows, "tier1.platform_form_templates");
    await prune("tier1.platform_form_templates", templateRows.map((r) => r.id));
  });

  console.log("seed-platform: date fictive scrise în baza demo");
  for (const [table, n] of Object.entries(counts)) console.log(`  ${table.padEnd(34)} ${n}`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
