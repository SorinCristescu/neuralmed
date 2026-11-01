import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { readLastReport } from "./check";
import { selectShots } from "./capture";
import { APP_URL, authFile, ROOT } from "./engine";
import { shotsToSync, syncSummary } from "./sync-report";

// npm run docs:sync [id…] — keep the Documentație in step with the app.
//
// Against the demo cabinet (DOCS_APP_URL, default https://demo.neuralmed.io;
// sign in first with `npm run docs:auth demo`, or scripts/docs/ci-auth.ts in
// CI; prepare its extra states with scripts/docs/prepare-cabinet.ts):
//   1. docs:check on every shot whose session is signed in;
//   2. on drift, docs:update recaptures exactly the changed shots;
//   3. docs:lint, for the screens still undocumented;
//   4. docs-drift-report/summary.md: what changed, the docs pages whose text
//      to re-read, the broken flows, what this run could not check.
// Exit 0: the docs are current. 1: screens changed (recaptured; the pages
// listed need a read). 2: the run itself broke.
//
// Never touches a database: the demo cabinet is the data (it replaced
// scripts/docs/seed-demo.ts, which wrote to production).

const REPORT_DIR = join(ROOT, "docs-drift-report");

function run(script: string, args: string[], capture = false) {
  return spawnSync(process.execPath, ["--import", "tsx", join("scripts", "docs", script), ...args], {
    cwd: ROOT,
    env: { ...process.env, DOCS_APP_URL: APP_URL },
    stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit",
    encoding: "utf8",
  });
}

function main() {
  const defs = selectShots(process.argv.slice(2)).filter((d) => !d.planned);
  const { run: toCheck, skipped } = shotsToSync(defs, (session) => existsSync(authFile(session)));
  if (toCheck.length === 0) {
    console.error("Nicio sesiune autentificată. Rulați întâi: npm run docs:auth demo");
    process.exit(2);
  }
  for (const s of skipped) console.log(`· ${s.id} — sesiunea „${s.persona}” nu e autentificată, sărită`);

  const check = run("check.ts", toCheck.map((d) => d.id));
  if (check.status !== 0 && check.status !== 1) process.exit(2);
  const report = readLastReport();
  if (!report) process.exit(2);

  let recaptureFailed = false;
  if (check.status === 1) {
    const update = run("capture.ts", ["--update"]);
    recaptureFailed = update.status !== 0;
  }

  const lint = run("lint.ts", [], true);
  const lintOut = lint.stdout ?? "";
  process.stdout.write(lintOut);
  const lintLine = lintOut.split("\n").find((l) => l.startsWith("docs:lint:")) ?? null;

  mkdirSync(REPORT_DIR, { recursive: true });
  const summary = syncSummary({
    app: report.app,
    checked: report.checked,
    changed: report.changed,
    recaptureFailed,
    skipped,
    lintLine,
  });
  writeFileSync(join(REPORT_DIR, "summary.md"), summary);
  console.log(`\n${summary}`);
  process.exit(report.changed.length ? 1 : 0);
}

main();
