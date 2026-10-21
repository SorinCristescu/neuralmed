import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Tier-2 (PHI) import boundary: only files listed in TIER2_ALLOWLIST.md may
// import the tier2 db client. The allowlist is parsed at lint time so the
// markdown file is the single source of truth (TASK-005).
const repoRoot = dirname(fileURLToPath(import.meta.url));
const tier2Allowlist = readFileSync(join(repoRoot, "TIER2_ALLOWLIST.md"), "utf8")
  .split("\n")
  .filter((line) => line.startsWith("- "))
  .map((line) => line.slice(2).trim())
  .filter(Boolean);

const tier2Restriction = {
  "no-restricted-imports": [
    "error",
    {
      patterns: [
        {
          group: ["**/lib/db/tier2/**", "@/lib/db/tier2/**"],
          message:
            "Tier-2 (PHI) client is access-controlled. Route data access through the session context helper, or add this file to TIER2_ALLOWLIST.md with a review.",
        },
      ],
    },
  ],
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    ".next-platform/**", // second local server (npm run docs:dev:platform)
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Planning docs and design-reference exports — not application source.
    "docs/**",
  ]),
  {
    rules: { ...tier2Restriction },
  },
  {
    // Allowlisted files (and the tier2 module itself) may import the client.
    // NOTE: this override clears ALL no-restricted-imports for these files —
    // revisit if other import restrictions are ever added.
    files: [...tier2Allowlist, "src/lib/db/tier2/**"],
    rules: { "no-restricted-imports": "off" },
  },
]);

export default eslintConfig;
