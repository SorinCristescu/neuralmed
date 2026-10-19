import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

// Brief §6.1: the platform never stores private key material. This test reads
// the signing migrations and fails if any column name starts to look like a
// place a key, PIN, password or PKCS#12 blob could live.

const FILES = [
  "0082_signing_credentials.sql",
  "0083_document_signatures.sql",
  "0084_agent_devices.sql",
];
const SECRET_LIKE = /(private_?key|^key$|_key$|pin|p12|pkcs12|pfx|password|passphrase|secret)/i;
// A PUBLIC key is the one key-shaped thing that belongs in the database (the
// agent device identity, 0084).
const PUBLIC = /^public_key$/;

function columnNames(sqlText: string): string[] {
  const names: string[] = [];
  for (const block of sqlText.matchAll(/CREATE TABLE[^(]+\(([\s\S]*?)\n\);/g)) {
    for (const line of block[1].split("\n")) {
      const m = line.match(/^\s{2}([a-z_]+)\s+[A-Z]/);
      if (m && m[1] !== "constraint") names.push(m[1]);
    }
  }
  for (const m of sqlText.matchAll(/ADD COLUMN IF NOT EXISTS ([a-z_]+)/g)) names.push(m[1]);
  return names;
}

describe("signing schema holds no secrets", () => {
  for (const file of FILES) {
    it(file, () => {
      const path = fileURLToPath(new URL(`../../db/migrations/${file}`, import.meta.url));
      const cols = columnNames(readFileSync(path, "utf8"));
      expect(cols.length).toBeGreaterThan(5);
      expect(cols.filter((c) => SECRET_LIKE.test(c) && !PUBLIC.test(c))).toEqual([]);
    });
  }
});
