// One-shot setup of the demo environment (docs/plans/cabinet-demo.md §Step 2).
// Run by a human, because it handles secrets; it never prints a secret value.
//
//   1. Put two values from the Supabase dashboard of the DEMO project in
//      .env.demo-input (template created on first run):
//        SUPABASE_DB_PASSWORD   Settings → Database → Reset database password
//        SUPABASE_SECRET_KEY    Settings → API Keys → Secret keys (sb_secret_…)
//      Optional, for the online demo: INNGEST_EVENT_KEY, INNGEST_SIGNING_KEY
//      from a SEPARATE Inngest environment (never production's).
//   2. node --import tsx scripts/demo/setup.ts            (local: DB, .env.local, data, audio)
//      node --import tsx scripts/demo/setup.ts --vercel   (also push the env to the linked Vercel project)
//
// Every step is idempotent: re-running skips what is already done.
// Secrets for the app (Clerk, Anthropic, ElevenLabs, redaction) are copied
// from the main checkout's .env and .env.local; messaging, billing, push and
// analytics keys are never copied.

import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync, copyFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { parseEnv } from "node:util";

import postgres from "postgres";

import { deployedEnv } from "./deployed-env";

const DEMO_REF = "pbwtfqwztsqeqxikpgge";
const PROD_REFS = ["tckhftermzbfttpnyxhx"];
const ROOT = process.cwd();
// The real app's env, read like Next.js does: .env, then .env.local on top.
const MAIN_DIR = resolve(process.env.MAIN_DIR ?? join(ROOT, "..", "neuralmed"));
const INPUT = join(ROOT, ".env.demo-input");
const OUT = join(ROOT, ".env.local");
const POOLER_HOSTS = ["aws-1-eu-central-1.pooler.supabase.com", "aws-0-eu-central-1.pooler.supabase.com"];
const withVercel = process.argv.includes("--vercel");

// Keys the demo app needs from the real app. Anything not listed stays out:
// no Twilio, Resend, Stripe, VAPID, PostHog, webhooks, agent or voice relay.
const COPY = [
  /^NEXT_PUBLIC_CLERK_/,
  /^CLERK_SECRET_KEY$/,
  /^SUPERADMIN_CLERK_IDS$/,
  // Suport (#228): the demo relays sesizări to the real app with the same secret.
  /^SUPPORT_RELAY_SECRET$/,
  /^ANTHROPIC_API_KEY$/,
  /^AI_MODEL_/,
  /^ELEVENLABS_(API_KEY|API_URL|STT_URL|STT_MODEL|STT_LANGUAGE|STT_BATCH_MODEL|MODEL|ZRM_CONFIRMED)$/,
  /^REDACTION_SERVICE_(URL|TOKEN)$/,
  /^NEXT_PUBLIC_PICOVOICE_ACCESS_KEY$/,
  /^PORTABILITY_ENABLED$/,
];
const NEVER = /^(TWILIO_|RESEND_|STRIPE_|VAPID_|NEXT_PUBLIC_VAPID|NEXT_PUBLIC_POSTHOG|CLERK_WEBHOOK|DATABASE_URL|SUPABASE_SECRET|NEXT_PUBLIC_SUPABASE|INNGEST_)/;

const step = (s: string) => console.log(`\n▸ ${s}`);
const pw = () => randomBytes(24).toString("hex");

function readEnv(path: string): Record<string, string> {
  return existsSync(path) ? (parseEnv(readFileSync(path, "utf8")) as Record<string, string>) : {};
}

function refuseProd(value: string, what: string) {
  if (PROD_REFS.some((r) => value.includes(r))) throw new Error(`${what} points at production. Refusing.`);
}

async function connectAdmin(password: string) {
  for (const host of POOLER_HOSTS) {
    const url = `postgresql://postgres.${DEMO_REF}:${encodeURIComponent(password)}@${host}:5432/postgres`;
    const sql = postgres(url, { prepare: false, max: 1, onnotice: () => {}, connect_timeout: 10 });
    try {
      await sql`select 1`;
      return { sql, url, host };
    } catch {
      await sql.end({ timeout: 1 }).catch(() => {});
    }
  }
  throw new Error("Could not connect to the demo database. Check SUPABASE_DB_PASSWORD.");
}

function run(label: string, args: string[], env: Record<string, string>) {
  step(label);
  const r = spawnSync(process.execPath, ["--import", "tsx", ...args], {
    cwd: ROOT,
    stdio: "inherit",
    env: { ...process.env, ...env },
  });
  if (r.status !== 0) throw new Error(`${label} failed`);
}

async function main() {
  // ── Inputs ────────────────────────────────────────────────────────────────
  if (!existsSync(INPUT)) {
    writeFileSync(
      INPUT,
      [
        "# Demo setup inputs (scripts/demo/setup.ts). Never commit; .env* is gitignored.",
        "SUPABASE_DB_PASSWORD=",
        "SUPABASE_SECRET_KEY=",
        "# Optional, for the online demo (a SEPARATE Inngest environment):",
        "INNGEST_EVENT_KEY=",
        "INNGEST_SIGNING_KEY=",
        "",
      ].join("\n"),
      { mode: 0o600 },
    );
    console.log(`Created ${INPUT}. Fill in the values, then run this again.`);
    return;
  }
  const input = readEnv(INPUT);
  if (!input.SUPABASE_DB_PASSWORD || !input.SUPABASE_SECRET_KEY) {
    throw new Error(`Fill SUPABASE_DB_PASSWORD and SUPABASE_SECRET_KEY in ${INPUT}.`);
  }
  const appEnv = { ...readEnv(join(MAIN_DIR, ".env")), ...readEnv(join(MAIN_DIR, ".env.local")) };
  if (!appEnv.CLERK_SECRET_KEY) throw new Error(`Could not read the app keys from ${MAIN_DIR}/.env(.local) (set MAIN_DIR=…).`);
  const existing = readEnv(OUT);

  // ── 1. Database ───────────────────────────────────────────────────────────
  step("Connecting to the demo database");
  const { sql, url: adminUrl, host } = await connectAdmin(input.SUPABASE_DB_PASSWORD);
  refuseProd(adminUrl, "The admin URL");
  console.log(`  connected via ${host}`);

  step("Applying migrations");
  await sql`create table if not exists public.demo_setup_migrations (name text primary key, applied_at timestamptz default now())`;
  const done = new Set((await sql<{ name: string }[]>`select name from public.demo_setup_migrations`).map((r) => r.name));
  const files = readdirSync(join(ROOT, "db", "migrations")).filter((f) => f.endsWith(".sql")).sort();
  let applied = 0;
  for (const f of files) {
    if (done.has(f)) continue;
    await sql.unsafe(readFileSync(join(ROOT, "db", "migrations", f), "utf8"));
    await sql`insert into public.demo_setup_migrations (name) values (${f})`;
    applied++;
    process.stdout.write(".");
  }
  console.log(`\n  ${applied} applied, ${files.length - applied} already there`);

  step("Worker passwords");
  const workers = { DATABASE_URL_TIER1: "tier1_worker", DATABASE_URL_TIER2: "tier2_worker", DATABASE_URL_AUDIT: "audit_writer" } as const;
  const workerUrls: Record<string, string> = {};
  for (const [key, role] of Object.entries(workers)) {
    if (existing[key]?.includes(`${role}.${DEMO_REF}`)) {
      workerUrls[key] = existing[key];
      console.log(`  ${role}: kept`);
      continue;
    }
    const p = pw();
    await sql.unsafe(`ALTER ROLE ${role} WITH PASSWORD '${p}'`);
    workerUrls[key] = `postgresql://${role}.${DEMO_REF}:${p}@${host}:6543/postgres`;
    console.log(`  ${role}: set`);
  }
  await sql.end();

  // ── 2. .env.local for the demo checkout ───────────────────────────────────
  step("Writing .env.local (demo)");
  if (existsSync(OUT)) copyFileSync(OUT, `${OUT}.bak`);
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(appEnv)) {
    if (COPY.some((re) => re.test(k)) && !NEVER.test(k)) env[k] = v;
  }
  Object.assign(env, {
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    NEXT_PUBLIC_SUPABASE_URL: `https://${DEMO_REF}.supabase.co`,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable__kUWRdzgzqtHUUNdECNGmg_Sp4KBD1J",
    SUPABASE_SECRET_KEY: input.SUPABASE_SECRET_KEY,
    DATABASE_URL_ADMIN: adminUrl,
    ...workerUrls,
    DEMO_MODE: "1",
    NEXT_PUBLIC_DEMO_MODE: "1",
    PROD_SUPABASE_REFS: PROD_REFS.join(","),
    DEMO_AI_DAILY_CAP: "15",
    DEMO_AI_GLOBAL_DAILY_CAP: "200",
    INNGEST_DEV: "1",
  });
  for (const v of Object.values(env)) if (v.includes("\n")) throw new Error("multi-line env value");
  writeFileSync(OUT, Object.entries(env).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join("\n") + "\n", { mode: 0o600 });
  for (const [k, v] of Object.entries(env)) if (/^(DATABASE_URL|NEXT_PUBLIC_SUPABASE_URL)/.test(k)) refuseProd(v, k);
  console.log(`  ${Object.keys(env).length} variables: ${Object.keys(env).sort().join(", ")}`);

  // ── 3. Data ───────────────────────────────────────────────────────────────
  if (!appEnv.DATABASE_URL_ADMIN) throw new Error("The main env has no DATABASE_URL_ADMIN to read reference data from.");
  run("Reference data (read-only from production: ICD-10, medicines, lab tests…)", ["scripts/demo/load-reference.ts"], {
    SOURCE_DATABASE_URL: appEnv.DATABASE_URL_ADMIN,
    TARGET_DATABASE_URL: adminUrl,
  });
  const storage = { NEXT_PUBLIC_SUPABASE_URL: env.NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY: env.SUPABASE_SECRET_KEY };
  run("Demo PDFs", ["scripts/demo/upload-static-files.ts"], storage);
  if (!appEnv.ELEVENLABS_API_KEY) throw new Error("The main env has no ELEVENLABS_API_KEY for the recordings.");
  run("Consultation recordings (ElevenLabs)", ["scripts/demo/generate-consultations.ts", "--upload"], {
    ...storage,
    ELEVENLABS_API_KEY: appEnv.ELEVENLABS_API_KEY,
  });

  // ── 4. Vercel (optional) ──────────────────────────────────────────────────
  if (withVercel) {
    step("Pushing env to the linked Vercel project (production)");
    const project = JSON.parse(readFileSync(join(ROOT, ".vercel", "project.json"), "utf8")) as { projectId: string };
    if (!project.projectId) throw new Error("Run `vercel link` in this folder first.");
    const inngest =
      input.INNGEST_EVENT_KEY && input.INNGEST_SIGNING_KEY
        ? { eventKey: input.INNGEST_EVENT_KEY, signingKey: input.INNGEST_SIGNING_KEY }
        : undefined;
    if (!inngest) console.log("  (no Inngest keys yet: the scribe will not finish notes online until they are added)");
    const remote = deployedEnv(env, { publicUrl: process.env.DEMO_PUBLIC_URL ?? "https://neuralmed-demo.vercel.app", inngest });
    for (const [k, v] of Object.entries(remote)) {
      spawnSync("vercel", ["env", "rm", k, "production", "--yes"], { cwd: ROOT, stdio: "ignore" });
      const r = spawnSync("vercel", ["env", "add", k, "production"], { cwd: ROOT, input: v, stdio: ["pipe", "ignore", "pipe"] });
      if (r.status !== 0) throw new Error(`vercel env add ${k} failed: ${r.stderr.toString().slice(0, 200)}`);
      process.stdout.write(".");
    }
    console.log(`\n  ${Object.keys(remote).length} variables set`);
  }

  console.log("\n✓ Demo setup done.");
}

main().catch((err) => {
  console.error(`\n✗ ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
