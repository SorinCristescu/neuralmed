import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Throwaway self-signed certificates for the agent protocol tests, generated
// with openssl on first use. Not committed: the repo ignores *.pem on purpose,
// and a private key in git — even a test one — trips secret scanners.

const NAMES = {
  "test-rsa": { args: ["-newkey", "rsa:2048"], subj: "/C=RO/O=NeuralMed Test/CN=Dr. Test RSA" },
  "test-ec": {
    args: ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256"],
    subj: "/C=RO/O=certSIGN Test/CN=Dr. Test EC",
  },
} as const;

let dir: string | null = null;

function ensure(): string {
  if (dir) return dir;
  dir = mkdtempSync(join(tmpdir(), "nm-agent-pki-"));
  for (const [name, spec] of Object.entries(NAMES)) {
    execFileSync(
      "openssl",
      [
        "req", "-x509", ...spec.args, "-nodes", "-sha256", "-days", "3650",
        "-keyout", join(dir, `${name}.key.pem`),
        "-out", join(dir, `${name}.cert.pem`),
        "-subj", spec.subj,
      ],
      { stdio: "ignore" },
    );
  }
  return dir;
}

/** e.g. agentPki("test-rsa.cert.pem") → PEM text */
export function agentPki(file: `${keyof typeof NAMES}.${"key" | "cert"}.pem`): string {
  return readFileSync(join(ensure(), file), "utf8");
}
