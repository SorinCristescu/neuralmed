#!/usr/bin/env node
// Publishes a NeuralMed agent release to the private Supabase bucket
// `agent-releases` (docs/cnas-agent-protocol.md §9.2–9.3).
//
//   node scripts/agent-release/publish.mjs --version 0.2.0 --dir dist [--dry-run]
//
// --dir holds the files named in §9.1:
//   NeuralMed-Agent-{v}.pkg, cnas-agent-darwin-universal,
//   NeuralMed-Agent-{v}-setup.exe, cnas-agent-windows-amd64.exe
//
// Env:
//   AGENT_RELEASE_SIGNING_KEY   base64 32-byte Ed25519 seed (always)
//   NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY   (not needed with --dry-run)
//
// Options:
//   --dry-run         sign, verify and print latest.json; upload nothing
//   --partial         allow publishing only some platforms (default: all)
//   --force           allow moving latest.json back to an older version
//   --current <file>  with --dry-run: merge into this latest.json instead of none
//   --out <file>      also write the resulting latest.json here
//
// Order: everything is signed and verified first; the versioned files are
// uploaded next; latest.json goes last, so it never points at missing files.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import {
  MANIFEST_PATH,
  RELEASE_BUCKET,
  RELEASE_PUBLIC_KEY,
  artifactPaths,
  buildEntry,
  manifestProblems,
  mergeManifest,
  platformIds,
  privateKeyFromSeed,
  publicKeyB64,
  versionFromRef,
} from "./release-lib.mjs";

function fail(/** @type {string} */ msg) {
  console.error(`error: ${msg}`);
  process.exit(1);
}

const { values: args } = parseArgs({
  options: {
    version: { type: "string" },
    dir: { type: "string" },
    "dry-run": { type: "boolean", default: false },
    partial: { type: "boolean", default: false },
    force: { type: "boolean", default: false },
    current: { type: "string" },
    out: { type: "string" },
  },
  strict: true,
});

if (!args.version || !args.dir) {
  fail("usage: publish.mjs --version X.Y.Z --dir <artifacts> [--dry-run] [--partial] [--force] [--out file]");
}
const dryRun = args["dry-run"];
let version;
try {
  version = versionFromRef(args.version);
} catch (e) {
  fail(/** @type {Error} */ (e).message);
}
const dir = args.dir;

// ---- key -------------------------------------------------------------------
let privateKey;
try {
  privateKey = privateKeyFromSeed(process.env.AGENT_RELEASE_SIGNING_KEY ?? "");
} catch (e) {
  fail(`AGENT_RELEASE_SIGNING_KEY: ${/** @type {Error} */ (e).message}`);
}
const pub = publicKeyB64(privateKey);
if (pub !== RELEASE_PUBLIC_KEY) {
  const msg = `signing key's public half ${pub} is not the release key compiled into the agent (${RELEASE_PUBLIC_KEY}); agents would reject this release`;
  if (!dryRun) fail(msg);
  console.warn(`warning: ${msg}`);
}

// ---- artifacts -------------------------------------------------------------
/** @type {{ platform: import("./release-lib.mjs").Platform, files: { local: string, remote: string, contentType: string }[], entry: import("./release-lib.mjs").PlatformEntry }[]} */
const releases = [];
for (const platform of platformIds()) {
  const paths = artifactPaths(platform, version);
  const installerLocal = join(dir, paths.installerFile);
  const binaryLocal = join(dir, paths.binaryFile);
  const have = [existsSync(installerLocal), existsSync(binaryLocal)];
  if (!have[0] && !have[1]) {
    if (!args.partial) fail(`${platform}: missing ${installerLocal} and ${binaryLocal}`);
    continue;
  }
  if (!have[0] || !have[1]) {
    fail(`${platform}: need both ${paths.installerFile} and ${paths.binaryFile} in ${dir}`);
  }
  const binary = readFileSync(binaryLocal);
  if (binary.length === 0) fail(`${binaryLocal} is empty`);
  const entry = buildEntry({ platform, version, binary, privateKey });
  releases.push({
    platform,
    entry,
    files: [
      { local: installerLocal, remote: paths.installer, contentType: "application/octet-stream" },
      { local: binaryLocal, remote: paths.binary, contentType: "application/octet-stream" },
    ],
  });
  console.log(`${platform}: sha256 ${entry.sha256}`);
}
if (releases.length === 0) fail(`no artifacts for ${version} in ${dir}`);

const next = {
  version,
  publishedAt: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
  platforms: Object.fromEntries(releases.map((r) => [r.platform, r.entry])),
};

// ---- merge + verify --------------------------------------------------------
/** @param {unknown} current */
function finalManifest(current) {
  let manifest;
  try {
    manifest = mergeManifest(/** @type {any} */ (current), next, { force: args.force });
  } catch (e) {
    fail(/** @type {Error} */ (e).message);
  }
  const problems = manifestProblems(manifest, pub);
  if (problems.length > 0) fail(`latest.json does not verify:\n  ${problems.join("\n  ")}`);
  return manifest;
}

function emit(/** @type {object} */ manifest) {
  const json = `${JSON.stringify(manifest, null, 2)}\n`;
  if (args.out) writeFileSync(args.out, json);
  console.log(json);
  return json;
}

if (dryRun) {
  const current = args.current ? JSON.parse(readFileSync(args.current, "utf8")) : null;
  emit(finalManifest(current));
  console.log("dry run: nothing uploaded");
  process.exit(0);
}

// ---- upload ----------------------------------------------------------------
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY;
if (!url || !secretKey) fail("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY must be set");

const { createClient } = await import("@supabase/supabase-js");
const supabase = createClient(url, secretKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const storage = supabase.storage;

// Private bucket, created if missing. Refuse to publish into a public one.
{
  const { data: bucket } = await storage.getBucket(RELEASE_BUCKET);
  if (bucket) {
    if (bucket.public) fail(`bucket '${RELEASE_BUCKET}' is public; make it private first`);
  } else {
    const { error } = await storage.createBucket(RELEASE_BUCKET, { public: false });
    if (error && !/already exists/i.test(error.message)) fail(`create bucket: ${error.message}`);
    console.log(`created private bucket '${RELEASE_BUCKET}'`);
  }
}

async function readCurrentManifest() {
  const { data, error } = await storage.from(RELEASE_BUCKET).download(MANIFEST_PATH);
  if (error) {
    const status = /** @type {any} */ (error).statusCode ?? /** @type {any} */ (error).status;
    if (String(status) === "404" || /not.?found/i.test(error.message)) return null;
    // supabase-js wraps a 404 body in a StorageUnknownError on some versions.
    const original = /** @type {any} */ (error).originalError;
    if (original && original.status === 404) return null;
    fail(`read ${MANIFEST_PATH}: ${error.message}`);
  }
  try {
    return JSON.parse(await /** @type {Blob} */ (data).text());
  } catch {
    fail(`existing ${MANIFEST_PATH} is not JSON; fix or delete it first`);
  }
}

const manifest = finalManifest(await readCurrentManifest());

for (const r of releases) {
  for (const f of r.files) {
    const body = readFileSync(f.local);
    const { error } = await storage.from(RELEASE_BUCKET).upload(f.remote, body, {
      contentType: f.contentType,
      upsert: true,
    });
    if (error) fail(`upload ${f.remote}: ${error.message}`);
    console.log(`uploaded ${f.remote} (${body.length} bytes)`);
  }
}

const json = emit(manifest);
{
  const { error } = await storage.from(RELEASE_BUCKET).upload(MANIFEST_PATH, Buffer.from(json, "utf8"), {
    contentType: "application/json",
    cacheControl: "60",
    upsert: true,
  });
  if (error) fail(`upload ${MANIFEST_PATH}: ${error.message}`);
}

// Read it back: what agents will be offered must verify.
const published = await readCurrentManifest();
const problems = manifestProblems(published, RELEASE_PUBLIC_KEY);
if (problems.length > 0) fail(`published latest.json does not verify:\n  ${problems.join("\n  ")}`);
console.log(`published ${version} → ${RELEASE_BUCKET}/${MANIFEST_PATH}`);
