import "server-only";

import { clerkClient } from "@clerk/nextjs/server";
import postgres from "postgres";
import Stripe from "stripe";

import { storageAdmin } from "@/lib/storage/client";

import { summarizeFootprint, type DeletionPreview, type DeletionStep, type Footprint } from "../practiceDeletionShape";

// «Șterge cabinetul» (docs/plans/stergere-cabinet.md, migration 0104).
//
// The database part is ONE call to tier1.delete_practice, which only the
// `postgres` role may run — hence the admin connection (DATABASE_URL_ADMIN),
// never the app's tier roles. Outside the database, what the cabinet holds
// elsewhere is cleaned after the rows are gone, each step on its own: a
// failure there is reported, never rolled back into the database.

type Refs = {
  name: string;
  clerkOrgId: string;
  stripeCustomerId: string | null;
  twilioNumberSid: string | null;
  files: { bucket: string; name: string }[];
};

function adminSql() {
  const url = process.env.DATABASE_URL_ADMIN;
  if (!url) throw new Error("DATABASE_URL_ADMIN is not set");
  return postgres(url, { prepare: false, max: 1, onnotice: () => {} });
}

async function readRefs(sql: postgres.Sql, practiceId: string): Promise<Refs | null> {
  const [p] = await sql<{ name: string; clerk_org_id: string; stripe_customer_id: string | null }[]>`
    select name, clerk_org_id, stripe_customer_id from tier1.practices where id = ${practiceId}
  `;
  if (!p) return null;
  const [t] = await sql<{ twilio_number_sid: string | null }[]>`
    select twilio_number_sid from tier1.cabinet_telephony where practice_id = ${practiceId}
  `;
  // Every bucket keys a cabinet's files under "<practiceId>/…". (A database
  // without Supabase Storage — CI's plain Postgres — has no files to find.)
  const [{ has_storage }] = await sql<{ has_storage: boolean }[]>`
    select to_regclass('storage.objects') is not null as has_storage
  `;
  const files = has_storage
    ? await sql<{ bucket: string; name: string }[]>`
        select bucket_id as bucket, name from storage.objects where name like ${`${practiceId}/%`}
      `
    : [];
  return {
    name: p.name,
    clerkOrgId: p.clerk_org_id,
    stripeCustomerId: p.stripe_customer_id,
    twilioNumberSid: t?.twilio_number_sid ?? null,
    files: [...files],
  };
}

/** What the dialog shows, counted in the database. Null when the cabinet is gone. */
export async function deletionPreview(practiceId: string): Promise<DeletionPreview | null> {
  const sql = adminSql();
  try {
    const refs = await readRefs(sql, practiceId);
    if (!refs) return null;
    const [row] = await sql<{ footprint: Footprint }[]>`
      select tier1.practice_footprint(${practiceId}::uuid) as footprint
    `;
    const { lines, clinicalRecords } = summarizeFootprint(row.footprint);
    return {
      practiceId,
      name: refs.name,
      lines,
      clinicalRecords,
      files: refs.files.length,
      external: {
        clerk: refs.clerkOrgId.startsWith("org_"),
        stripe: Boolean(refs.stripeCustomerId),
        twilio: Boolean(refs.twilioNumberSid),
      },
    };
  } finally {
    await sql.end();
  }
}

export type DeletionOutcome =
  | { ok: true; name: string; steps: DeletionStep[] }
  | { ok: false; message: string };

/** Delete the cabinet: the database in one transaction, then the rest. */
export async function deletePracticeEverywhere(practiceId: string): Promise<DeletionOutcome> {
  const sql = adminSql();
  let refs: Refs | null;
  try {
    refs = await readRefs(sql, practiceId);
    if (!refs) return { ok: false, message: "Cabinetul nu mai există." };
    await sql.begin((tx) => tx`select tier1.delete_practice(${practiceId}::uuid)`);
  } catch (err) {
    console.error("[delete-practice] database delete failed:", err instanceof Error ? err.message : err);
    return { ok: false, message: "Ștergerea din baza de date a eșuat. Nimic nu a fost șters." };
  } finally {
    await sql.end();
  }

  const steps: DeletionStep[] = [{ step: "Baza de date", ok: true }];
  steps.push(await removeFiles(refs.files));
  if (refs.stripeCustomerId) steps.push(await deleteStripeCustomer(refs.stripeCustomerId));
  if (refs.twilioNumberSid) steps.push(await releaseTwilioNumber(refs.twilioNumberSid));
  if (refs.clerkOrgId.startsWith("org_")) steps.push(await deleteClerkOrganization(refs.clerkOrgId));
  return { ok: true, name: refs.name, steps };
}

async function removeFiles(files: Refs["files"]): Promise<DeletionStep> {
  if (files.length === 0) return { step: "Fișiere", ok: true, detail: "niciun fișier" };
  const byBucket = new Map<string, string[]>();
  for (const f of files) byBucket.set(f.bucket, [...(byBucket.get(f.bucket) ?? []), f.name]);
  let failed = 0;
  for (const [bucket, names] of byBucket) {
    for (let i = 0; i < names.length; i += 100) {
      const chunk = names.slice(i, i + 100);
      const { error } = await storageAdmin.storage.from(bucket).remove(chunk);
      if (error) failed += chunk.length;
    }
  }
  return failed === 0
    ? { step: "Fișiere", ok: true, detail: `${files.length} șterse` }
    : { step: "Fișiere", ok: false, detail: `${failed} din ${files.length} nu au putut fi șterse` };
}

// Deleting the Stripe customer cancels its subscriptions at once: nothing is
// billed for a cabinet that no longer exists.
async function deleteStripeCustomer(customerId: string): Promise<DeletionStep> {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return { step: "Stripe", ok: false, detail: "STRIPE_SECRET_KEY lipsește — anulați manual" };
  try {
    await new Stripe(key).customers.del(customerId);
    return { step: "Stripe", ok: true, detail: "client și abonamente anulate" };
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === "resource_missing") return { step: "Stripe", ok: true, detail: "clientul nu mai exista" };
    return { step: "Stripe", ok: false, detail: `de anulat manual (${customerId})` };
  }
}

// The cabinet's dedicated number costs every month until released.
async function releaseTwilioNumber(numberSid: string): Promise<DeletionStep> {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  if (!sid || !token) return { step: "Twilio", ok: false, detail: "credențiale lipsă — eliberați numărul manual" };
  const res = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${sid}/IncomingPhoneNumbers/${numberSid}.json`,
    {
      method: "DELETE",
      headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}` },
    },
  ).catch(() => null);
  if (res && (res.status === 204 || res.status === 404)) {
    return { step: "Twilio", ok: true, detail: res.status === 204 ? "număr eliberat" : "numărul nu mai exista" };
  }
  return { step: "Twilio", ok: false, detail: `de eliberat manual (${numberSid})` };
}

async function deleteClerkOrganization(orgId: string): Promise<DeletionStep> {
  try {
    const clerk = await clerkClient();
    await clerk.organizations.deleteOrganization(orgId);
    return { step: "Clerk", ok: true, detail: "organizație ștearsă" };
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status === 404) return { step: "Clerk", ok: true, detail: "organizația nu mai exista" };
    return { step: "Clerk", ok: false, detail: `de șters manual (${orgId})` };
  }
}
