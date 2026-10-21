"use server";

import { revalidatePath } from "next/cache";
import { desc, eq, sql, type SQL } from "drizzle-orm";
import { z } from "zod";

import { platformCaps } from "@/lib/auth/platform-capabilities";
import { getPlatformContext } from "@/lib/auth/platform-context";
import { db1 } from "@/lib/db/tier1/client";
import { newsletters } from "@/lib/db/tier1/schema";
import { listDemoBookings, type DemoBookingRow } from "@/features/platform/server/demo";
import { inngest } from "@/inngest/client";

// Platform Databases operator actions (M2a). Medicines reference data is
// non-PHI tier1, so these gate on the platform `databases` capability
// (superAdmin) and read tier1 directly. The practice-plane actions
// (searchMedicines/getCurrentRcp, members-only) stay untouched.

async function hasDatabasesCap(): Promise<boolean> {
  const ctx = await getPlatformContext();
  return !!ctx && platformCaps(ctx).databases;
}

// ── Full nomenclator list: search + filter + sort + server pagination ──
export type MedicineRow = {
  cimCode: string;
  commercialName: string;
  dci: string | null;
  atcCode: string | null;
  pharmForm: string | null;
  concentration: string | null;
  pkg: string | null; // packaging description
  mah: string | null; // marketing-authorisation holder
  appNumber: string | null;
  appStatus: string | null;
  active: boolean;
  rcpUrl: string | null;
  prospectUrl: string | null;
  ambalajUrl: string | null;
  producer: string | null;
  therapeuticAction: string | null;
  prescription: string | null;
  packageVolume: string | null;
  packageValidity: string | null;
  symBulina: string | null;
  symDiez: string | null;
  symStea: string | null;
  symTriunghi: string | null;
  symDreptunghi: string | null;
  regType: string | null;
};

export type MedicinesListParams = {
  q?: string;
  appStatus?: string; // exact match; omit/"" = any
  active?: "all" | "active" | "inactive";
  sort?: "name" | "dci" | "atc";
  dir?: "asc" | "desc";
  page?: number; // 1-based
};

const PAGE_SIZE = 25;
// Whitelist: the sort key can only ever be one of these columns (no injection).
const SORT_COL: Record<string, string> = {
  name: "commercial_name",
  dci: "dci",
  atc: "atc_code",
};

export async function listMedicines(
  params: MedicinesListParams,
): Promise<
  | { ok: true; data: { rows: MedicineRow[]; total: number; page: number; pageSize: number } }
  | { ok: false }
> {
  if (!(await hasDatabasesCap())) return { ok: false };

  const q = (params.q ?? "").trim();
  const page = Math.max(1, params.page ?? 1);
  const col = SORT_COL[params.sort ?? "name"] ?? "commercial_name";
  const dir = params.dir === "desc" ? sql`DESC` : sql`ASC`;

  const conds: SQL[] = [];
  if (q.length >= 1) {
    const like = `%${q}%`;
    conds.push(
      sql`(public.f_unaccent(m.commercial_name) ILIKE public.f_unaccent(${like})
        OR public.f_unaccent(coalesce(m.dci,'')) ILIKE public.f_unaccent(${like}))`,
    );
  }
  if (params.appStatus) conds.push(sql`m.app_status = ${params.appStatus}`);
  if (params.active === "active") conds.push(sql`m.active = true`);
  else if (params.active === "inactive") conds.push(sql`m.active = false`);
  const whereSql = conds.length ? sql`WHERE ${sql.join(conds, sql` AND `)}` : sql``;

  const rows = (await db1.execute(sql`
    SELECT m.cim_code, m.commercial_name, m.dci, m.atc_code, m.pharm_form,
           m.concentration, m.package, m.mah, m.app_number, m.app_status, m.active,
           m.rcp_url, m.prospect_url, m.ambalaj_url,
           m.producer, m.therapeutic_action, m.prescription, m.package_volume,
           m.package_validity, m.sym_bulina, m.sym_diez, m.sym_stea,
           m.sym_triunghi, m.sym_dreptunghi, m.reg_type
    FROM tier1.medicines m
    ${whereSql}
    ORDER BY ${sql.raw(`m.${col}`)} ${dir} NULLS LAST, m.commercial_name ASC
    LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}
  `)) as unknown as {
    cim_code: string;
    commercial_name: string;
    dci: string | null;
    atc_code: string | null;
    pharm_form: string | null;
    concentration: string | null;
    package: string | null;
    mah: string | null;
    app_number: string | null;
    app_status: string | null;
    active: boolean;
    rcp_url: string | null;
    prospect_url: string | null;
    ambalaj_url: string | null;
    producer: string | null;
    therapeutic_action: string | null;
    prescription: string | null;
    package_volume: string | null;
    package_validity: string | null;
    sym_bulina: string | null;
    sym_diez: string | null;
    sym_stea: string | null;
    sym_triunghi: string | null;
    sym_dreptunghi: string | null;
    reg_type: string | null;
  }[];

  const [{ n }] = (await db1.execute(sql`
    SELECT count(*)::int AS n FROM tier1.medicines m ${whereSql}
  `)) as unknown as { n: number }[];

  return {
    ok: true,
    data: {
      rows: rows.map((r) => ({
        cimCode: r.cim_code,
        commercialName: r.commercial_name,
        dci: r.dci,
        atcCode: r.atc_code,
        pharmForm: r.pharm_form,
        concentration: r.concentration,
        pkg: r.package,
        mah: r.mah,
        appNumber: r.app_number,
        appStatus: r.app_status,
        active: r.active,
        rcpUrl: r.rcp_url,
        prospectUrl: r.prospect_url,
        ambalajUrl: r.ambalaj_url,
        producer: r.producer,
        therapeuticAction: r.therapeutic_action,
        prescription: r.prescription,
        packageVolume: r.package_volume,
        packageValidity: r.package_validity,
        symBulina: r.sym_bulina,
        symDiez: r.sym_diez,
        symStea: r.sym_stea,
        symTriunghi: r.sym_triunghi,
        symDreptunghi: r.sym_dreptunghi,
        regType: r.reg_type,
      })),
      total: n,
      page,
      pageSize: PAGE_SIZE,
    },
  };
}

// ── Lab tests catalogue (Synevo/MedLife, per-source) ──────────────────────
export type LabTestRow = {
  id: string;
  source: string;
  name: string;
  category: string | null;
  subcategory: string | null;
  priceCents: number | null;
  sourceUrl: string;
  description: string | null;
};

export type LabTestsListParams = {
  q?: string;
  source?: string;
  category?: string;
  sort?: "name" | "price" | "category";
  dir?: "asc" | "desc";
  page?: number;
};

const LAB_PAGE_SIZE = 25;
const LAB_SORT_COL: Record<string, string> = {
  name: "name",
  price: "price_cents",
  category: "category",
};

export async function listLabTests(
  params: LabTestsListParams,
): Promise<
  | {
      ok: true;
      data: {
        rows: LabTestRow[];
        total: number;
        page: number;
        pageSize: number;
        categories: string[];
        sources: string[];
      };
    }
  | { ok: false }
> {
  if (!(await hasDatabasesCap())) return { ok: false };

  const q = (params.q ?? "").trim();
  const page = Math.max(1, params.page ?? 1);
  const col = LAB_SORT_COL[params.sort ?? "name"] ?? "name";
  const dir = params.dir === "desc" ? sql`DESC` : sql`ASC`;

  const conds: SQL[] = [];
  if (q.length >= 1) {
    conds.push(sql`public.f_unaccent(t.name) ILIKE public.f_unaccent(${"%" + q + "%"})`);
  }
  if (params.source) conds.push(sql`t.source = ${params.source}`);
  if (params.category) conds.push(sql`t.category = ${params.category}`);
  const whereSql = conds.length ? sql`WHERE ${sql.join(conds, sql` AND `)}` : sql``;

  const rows = (await db1.execute(sql`
    SELECT t.id, t.source, t.name, t.category, t.subcategory, t.price_cents, t.source_url, t.description
    FROM tier1.lab_tests t
    ${whereSql}
    ORDER BY ${sql.raw(`t.${col}`)} ${dir} NULLS LAST, t.name ASC
    LIMIT ${LAB_PAGE_SIZE} OFFSET ${(page - 1) * LAB_PAGE_SIZE}
  `)) as unknown as {
    id: string;
    source: string;
    name: string;
    category: string | null;
    subcategory: string | null;
    price_cents: number | null;
    source_url: string;
    description: string | null;
  }[];

  const [{ n }] = (await db1.execute(sql`
    SELECT count(*)::int AS n FROM tier1.lab_tests t ${whereSql}
  `)) as unknown as { n: number }[];

  const cats = (await db1.execute(sql`
    SELECT DISTINCT category FROM tier1.lab_tests WHERE category IS NOT NULL ORDER BY category
  `)) as unknown as { category: string }[];
  const srcs = (await db1.execute(sql`
    SELECT DISTINCT source FROM tier1.lab_tests ORDER BY source
  `)) as unknown as { source: string }[];

  return {
    ok: true,
    data: {
      rows: rows.map((r) => ({
        id: r.id,
        source: r.source,
        name: r.name,
        category: r.category,
        subcategory: r.subcategory,
        priceCents: r.price_cents,
        sourceUrl: r.source_url,
        description: r.description,
      })),
      total: n,
      page,
      pageSize: LAB_PAGE_SIZE,
      categories: cats.map((c) => c.category),
      sources: srcs.map((s) => s.source),
    },
  };
}

export type LabSourceStatus = { source: string; count: number; lastSyncedAt: Date | null };
export async function listLabSourceStatus(): Promise<LabSourceStatus[]> {
  if (!(await hasDatabasesCap())) return [];
  const rows = (await db1.execute(sql`
    SELECT source, count(*)::int AS count, max(last_seen_at) AS last_synced_at
    FROM tier1.lab_tests GROUP BY source ORDER BY source
  `)) as unknown as { source: string; count: number; last_synced_at: Date | null }[];
  return rows.map((r) => ({ source: r.source, count: r.count, lastSyncedAt: r.last_synced_at }));
}

// Baze de date → Newslettere: every address collected by the /contact
// newsletter form (tier1.newsletters, 0088), newest first.
export type NewsletterRow = {
  id: string;
  email: string;
  lang: string;
  source: string;
  createdAt: Date;
  unsubscribedAt: Date | null;
};
export async function listNewsletters(): Promise<NewsletterRow[]> {
  if (!(await hasDatabasesCap())) return [];
  return db1
    .select({
      id: newsletters.id,
      email: newsletters.email,
      lang: newsletters.lang,
      source: newsletters.source,
      createdAt: newsletters.createdAt,
      unsubscribedAt: newsletters.unsubscribedAt,
    })
    .from(newsletters)
    .orderBy(desc(newsletters.createdAt));
}

// Newslettere switch: manual opt-out (or undo) by the operator. Uses the same
// unsubscribed_at marker as a real opt-out; re-subscribing on /contact still
// clears it.
const newsletterActiveSchema = z.object({ id: z.uuid(), active: z.boolean() });

export async function setNewsletterActive(input: z.infer<typeof newsletterActiveSchema>) {
  if (!(await hasDatabasesCap())) {
    return { ok: false as const, message: "Acces doar pentru superadmin." };
  }
  const parsed = newsletterActiveSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, message: "Date invalide." };
  await db1
    .update(newsletters)
    .set({ unsubscribedAt: parsed.data.active ? null : new Date() })
    .where(eq(newsletters.id, parsed.data.id));
  revalidatePath("/platform/databases");
  return { ok: true as const };
}

// Baze de date → Cereri demo: every request sent through the demo form on
// /contact (tier1.demo_requests, 0090), newest first.
export async function listDemoRequests(): Promise<DemoBookingRow[]> {
  if (!(await hasDatabasesCap())) return [];
  return listDemoBookings(1000);
}

// Manual lab scrape: each source ships a `lab/sync.<source>` event trigger
// alongside its monthly cron (src/inngest/sync-lab.ts). Enqueues a background
// scrape; the Lab card updates once Inngest finishes.
const LAB_SYNC_EVENT: Record<string, string> = {
  synevo: "lab/sync.synevo",
  medlife: "lab/sync.medlife",
};

export async function triggerLabScrape(
  target: "synevo" | "medlife" | "all",
): Promise<{ ok: boolean; error?: string }> {
  if (!(await hasDatabasesCap()))
    return {
      ok: false,
      error: "Doar administratorul platformei poate porni sincronizarea.",
    };
  const names =
    target === "all" ? Object.values(LAB_SYNC_EVENT) : [LAB_SYNC_EVENT[target]];
  try {
    await inngest.send(names.map((name) => ({ name })));
  } catch {
    return { ok: false, error: "Coada de sincronizare indisponibilă (Inngest)." };
  }
  revalidatePath("/platform/databases");
  return { ok: true };
}

// Manual ANMDMR sync: the nomenclator ships a `medicines/sync.anmdmr` event
// trigger alongside its weekly cron (src/inngest/sync-anmdmr.ts). This enqueues
// a background run; results land on the source status + anomaly queue once
// Inngest processes it. Payload carries nothing — the nomenclator is public.
export async function triggerMedicinesSync(): Promise<{ ok: boolean; error?: string }> {
  if (!(await hasDatabasesCap()))
    return {
      ok: false,
      error: "Doar administratorul platformei poate porni sincronizarea.",
    };
  try {
    await inngest.send({ name: "medicines/sync.anmdmr" });
  } catch {
    return { ok: false, error: "Coada de sincronizare indisponibilă (Inngest)." };
  }
  revalidatePath("/platform/databases");
  return { ok: true };
}
