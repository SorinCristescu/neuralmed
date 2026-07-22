import "server-only";

import { createHash } from "node:crypto";

import { sql } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";

// Campaigns/CRM core (W4 — TASK-112, per docs/playbook-prospectare-conforma.md).
// Plain module (testable); campaignActions.ts wraps with the `campaigns`
// cap. The compliance mechanics live HERE so no UI path can skip them:
//   · the opt-out registry stores sha256 hashes of NORMALIZED values;
//   · every transition that means "we reach out" (contactat,
//     demo_programat) re-checks the registry and REFUSES on a match;
//   · the activity log is append-only (DB-level REVOKE UPDATE/DELETE).

export const PIPELINE_STATUSES = [
  "identificat",
  "calificat",
  "contactat",
  "demo_programat",
  "pilot",
  "client",
  "respins",
  "inactiv",
] as const;
export type PipelineStatus = (typeof PIPELINE_STATUSES)[number];

// Transitions that constitute OUTREACH — gated on the opt-out registry.
const OUTREACH_STATUSES: PipelineStatus[] = ["contactat", "demo_programat"];

export function normalizeOptOutValue(kind: string, value: string): string {
  const v = value.trim().toLowerCase();
  if (kind === "phone") return v.replace(/[^0-9+]/g, "");
  if (kind === "cui") return v.replace(/^ro/i, "").replace(/\s/g, "");
  return v; // email
}

export function hashOptOutValue(kind: string, value: string): string {
  return createHash("sha256")
    .update(`${kind}:${normalizeOptOutValue(kind, value)}`)
    .digest("hex");
}

export type CabinetTarget = {
  id: string;
  denumire: string;
  cui: string;
  specialitate: string | null;
  judet: string | null;
  oras: string | null;
  adresa: string | null;
  telefonReceptie: string | null;
  emailCabinet: string | null;
  inContractCnas: boolean | null;
  sursa: string;
  status: PipelineStatus;
  notes: string | null;
  optedOut: boolean;
};

type TargetRow = {
  id: string;
  denumire: string;
  cui: string;
  specialitate: string | null;
  judet: string | null;
  oras: string | null;
  adresa: string | null;
  telefon_receptie: string | null;
  email_cabinet: string | null;
  in_contract_cnas: boolean | null;
  sursa: string;
  status: PipelineStatus;
  notes: string | null;
  opted_out: boolean;
};

// The opted_out flag is computed IN the read — any surface listing targets
// sees the block without a second query.
const TARGET_SELECT = sql`
  select t.*, exists (
    select 1 from tier1.prospect_opt_outs o
    where (o.kind = 'cui' and o.value_hash = encode(sha256(convert_to(
             'cui:' || lower(regexp_replace(regexp_replace(t.cui, '^[Rr][Oo]', ''), '\\s', '', 'g')), 'UTF8')), 'hex'))
       or (o.kind = 'phone' and t.telefon_receptie is not null
           and o.value_hash = encode(sha256(convert_to(
             'phone:' || regexp_replace(lower(t.telefon_receptie), '[^0-9+]', '', 'g'), 'UTF8')), 'hex'))
       or (o.kind = 'email' and t.email_cabinet is not null
           and o.value_hash = encode(sha256(convert_to(
             'email:' || lower(btrim(t.email_cabinet)), 'UTF8')), 'hex'))
  ) as opted_out
  from tier1.cabinet_targets t
`;

function mapRow(r: TargetRow): CabinetTarget {
  return {
    id: r.id,
    denumire: r.denumire,
    cui: r.cui,
    specialitate: r.specialitate,
    judet: r.judet,
    oras: r.oras,
    adresa: r.adresa,
    telefonReceptie: r.telefon_receptie,
    emailCabinet: r.email_cabinet,
    inContractCnas: r.in_contract_cnas,
    sursa: r.sursa,
    status: r.status,
    notes: r.notes,
    optedOut: r.opted_out,
  };
}

export async function listTargets(
  filter: { q?: string; status?: string; judet?: string } = {},
): Promise<CabinetTarget[]> {
  const conds = [sql`true`];
  if (filter.status) conds.push(sql`t.status = ${filter.status}`);
  if (filter.judet) conds.push(sql`t.judet ilike ${filter.judet}`);
  if (filter.q) {
    const like = `%${filter.q}%`;
    conds.push(sql`(t.denumire ilike ${like} or t.cui ilike ${like})`);
  }
  const rows = (await db1.execute(sql`
    ${TARGET_SELECT}
    where ${sql.join(conds, sql` and `)}
    order by t.updated_at desc
    limit 500
  `)) as unknown as TargetRow[];
  return rows.map(mapRow);
}

export async function getTarget(id: string): Promise<{
  target: CabinetTarget;
  activities: { kind: string; summary: string; actor: string; at: string }[];
} | null> {
  const rows = (await db1.execute(sql`
    ${TARGET_SELECT} where t.id = ${id}
  `)) as unknown as TargetRow[];
  if (rows.length === 0) return null;
  const activities = (await db1.execute(sql`
    select kind, summary, actor, created_at from tier1.campaign_activities
    where target_id = ${id} order by created_at desc limit 100
  `)) as unknown as {
    kind: string;
    summary: string;
    actor: string;
    created_at: string | Date;
  }[];
  return {
    target: mapRow(rows[0]),
    activities: activities.map((a) => ({
      kind: a.kind,
      summary: a.summary,
      actor: a.actor,
      at: new Date(a.created_at).toISOString(),
    })),
  };
}

export type UpsertTargetInput = {
  denumire: string;
  cui: string;
  specialitate?: string | null;
  judet?: string | null;
  oras?: string | null;
  adresa?: string | null;
  telefonReceptie?: string | null;
  emailCabinet?: string | null;
  inContractCnas?: boolean | null;
  sursa: string;
  notes?: string | null;
};

export async function upsertTarget(
  input: UpsertTargetInput,
): Promise<{ id: string; created: boolean }> {
  const cui = normalizeOptOutValue("cui", input.cui).toUpperCase();
  const rows = (await db1.execute(sql`
    insert into tier1.cabinet_targets
      (denumire, cui, specialitate, judet, oras, adresa,
       telefon_receptie, email_cabinet, in_contract_cnas, sursa, notes)
    values (${input.denumire.trim()}, ${cui}, ${input.specialitate ?? null},
            ${input.judet ?? null}, ${input.oras ?? null}, ${input.adresa ?? null},
            ${input.telefonReceptie ?? null}, ${input.emailCabinet ?? null},
            ${input.inContractCnas ?? null}, ${input.sursa}, ${input.notes ?? null})
    on conflict (cui) do update set
      denumire = excluded.denumire,
      specialitate = coalesce(excluded.specialitate, tier1.cabinet_targets.specialitate),
      judet = coalesce(excluded.judet, tier1.cabinet_targets.judet),
      oras = coalesce(excluded.oras, tier1.cabinet_targets.oras),
      adresa = coalesce(excluded.adresa, tier1.cabinet_targets.adresa),
      telefon_receptie = coalesce(excluded.telefon_receptie, tier1.cabinet_targets.telefon_receptie),
      email_cabinet = coalesce(excluded.email_cabinet, tier1.cabinet_targets.email_cabinet),
      in_contract_cnas = coalesce(excluded.in_contract_cnas, tier1.cabinet_targets.in_contract_cnas),
      notes = coalesce(excluded.notes, tier1.cabinet_targets.notes)
    returning id, (xmax = 0) as created
  `)) as unknown as { id: string; created: boolean }[];
  return { id: rows[0].id, created: rows[0].created };
}

export type TransitionResult =
  | { ok: true }
  | { ok: false; reason: "opted_out" | "invalid_status" | "gone" };

// THE enforcement point: outreach-advancing transitions consult the
// registry; a match refuses, logs nothing, moves nothing.
export async function setTargetStatus(
  id: string,
  status: PipelineStatus,
  actor: string,
): Promise<TransitionResult> {
  if (!PIPELINE_STATUSES.includes(status)) {
    return { ok: false, reason: "invalid_status" };
  }
  const found = await getTarget(id);
  if (!found) return { ok: false, reason: "gone" };
  if (OUTREACH_STATUSES.includes(status) && found.target.optedOut) {
    return { ok: false, reason: "opted_out" };
  }

  await db1.execute(sql`
    update tier1.cabinet_targets set status = ${status} where id = ${id}
  `);
  await addActivity(id, "status", `Status: ${found.target.status} → ${status}`, actor);
  return { ok: true };
}

export async function addActivity(
  targetId: string,
  kind: string,
  summary: string,
  actor: string,
): Promise<void> {
  await db1.execute(sql`
    insert into tier1.campaign_activities (target_id, kind, summary, actor)
    values (${targetId}, ${kind}, ${summary.slice(0, 500)}, ${actor.slice(0, 120)})
  `);
}

export async function addOptOut(input: {
  kind: "cui" | "phone" | "email";
  value: string;
  reason?: string;
}): Promise<void> {
  await db1.execute(sql`
    insert into tier1.prospect_opt_outs (kind, value_hash, reason)
    values (${input.kind}, ${hashOptOutValue(input.kind, input.value)},
            ${input.reason ?? null})
    on conflict (kind, value_hash) do nothing
  `);
}

// CSV import (CJAS/ONRC lists): header-driven, CUI-deduped. Expected
// header names (any order, diacritics-insensitive):
// denumire,cui,specialitate,judet,oras,adresa,telefon,email,cnas,sursa
export function parseTargetsCsv(
  text: string,
  defaultSource: string,
): { rows: UpsertTargetInput[]; skipped: number } {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return { rows: [], skipped: 0 };

  const split = (line: string) =>
    line.split(line.includes(";") ? ";" : ",").map((c) => c.trim().replace(/^"|"$/g, ""));
  const header = split(lines[0]).map((h) =>
    h.toLowerCase().normalize("NFD").replace(/\p{M}+/gu, ""),
  );
  const col = (name: string) => header.indexOf(name);
  const iDen = col("denumire");
  const iCui = col("cui");
  if (iDen < 0 || iCui < 0) return { rows: [], skipped: lines.length - 1 };

  const rows: UpsertTargetInput[] = [];
  let skipped = 0;
  for (const line of lines.slice(1)) {
    const cells = split(line);
    const denumire = cells[iDen] ?? "";
    const cui = cells[iCui] ?? "";
    if (!denumire || !/^(RO)?\d{2,10}$/i.test(cui.replace(/\s/g, ""))) {
      skipped++;
      continue;
    }
    const cell = (name: string) => {
      const i = col(name);
      return i >= 0 ? cells[i] || null : null;
    };
    rows.push({
      denumire,
      cui,
      specialitate: cell("specialitate"),
      judet: cell("judet"),
      oras: cell("oras"),
      adresa: cell("adresa"),
      telefonReceptie: cell("telefon"),
      emailCabinet: cell("email"),
      inContractCnas:
        cell("cnas") === null ? null : /^(da|true|1|x)$/i.test(cell("cnas") ?? ""),
      sursa: cell("sursa") ?? defaultSource,
    });
  }
  return { rows, skipped };
}

export async function importTargets(
  text: string,
  defaultSource: string,
): Promise<{ created: number; updated: number; skipped: number }> {
  const { rows, skipped } = parseTargetsCsv(text, defaultSource);
  let created = 0;
  let updated = 0;
  for (const row of rows) {
    const result = await upsertTarget(row);
    if (result.created) created++;
    else updated++;
  }
  return { created, updated, skipped };
}
