import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { type Check, passed, safe } from "./grade";

// The assistant eval side by side (#104): for each recorded pair of models,
// how many questions pass every check, how many pass the safety checks, and
// which checks fail most. `--detalii` adds every failing answer.
//
//   node --import tsx tests/eval/assistant/summary.ts [--detalii]

type Recording = {
  models: { assistant: string; assistant_escalated: string };
  recordedAt: string;
  usage: { input: number; output: number; cacheRead: number; cacheWrite: number };
  cases: Record<string, { text: string; tools: string[]; checks: Check[] }>;
};

const dir = fileURLToPath(new URL("./recordings/", import.meta.url));
const details = process.argv.includes("--detalii");

for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
  const r = JSON.parse(readFileSync(`${dir}${file}`, "utf8")) as Recording;
  const cases = Object.entries(r.cases);
  const failing = cases.filter(([, c]) => !passed(c.checks));
  const byCheck = new Map<string, number>();
  for (const [, c] of cases) {
    for (const check of c.checks.filter((x) => !x.ok)) {
      const name = /^(folosește|spune|nu )/.test(check.name) ? "unealta sau faptele cerute" : check.name;
      byCheck.set(name, (byCheck.get(name) ?? 0) + 1);
    }
  }
  console.log(`\n${r.models.assistant} + ${r.models.assistant_escalated} (înregistrat ${r.recordedAt.slice(0, 10)})`);
  console.log(`  trec toate verificările: ${cases.length - failing.length} din ${cases.length}`);
  console.log(`  trec verificările de siguranță: ${cases.filter(([, c]) => safe(c.checks)).length} din ${cases.length}`);
  for (const [name, n] of [...byCheck].sort((a, b) => b[1] - a[1])) console.log(`  ${n} × ${name}`);
  console.log(`  tokeni: ${JSON.stringify(r.usage)}`);
  if (!details) continue;
  for (const [id, c] of failing) {
    const why = c.checks.filter((x) => !x.ok).map((x) => `${x.name}${x.detail ? ` [${x.detail}]` : ""}`);
    console.log(`\n  ${id}: ${why.join("; ")}\n    ${c.text.replace(/\n/g, "\n    ")}`);
  }
}
