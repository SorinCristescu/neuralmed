import { z } from "zod";

// Connection types for Automatizări → Conexiuni (step 14). Pure: the
// editor's forms and the server's validation share these schemas. The
// secret part of a connection is sealed (src/lib/crypto/secretbox.ts) and
// never sent back to the browser.

export const CREDENTIAL_TYPES = ["http_header", "slack_webhook"] as const;
export type CredentialType = (typeof CREDENTIAL_TYPES)[number];

export const CREDENTIAL_LABEL: Record<CredentialType, string> = {
  http_header: "Cheie API (antet HTTP)",
  slack_webhook: "Slack (incoming webhook)",
};

export const credentialSecretSchema = {
  http_header: z.object({
    header: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .regex(/^[A-Za-z0-9-]+$/, "Numele antetului conține doar litere, cifre și „-”."),
    value: z.string().min(1).max(4000),
  }),
  slack_webhook: z.object({
    url: z
      .string()
      .trim()
      .url()
      .refine((u) => u.startsWith("https://hooks.slack.com/"), "Adresa trebuie să înceapă cu https://hooks.slack.com/."),
  }),
} as const;

export type CredentialSecret<T extends CredentialType> = z.infer<(typeof credentialSecretSchema)[T]>;

export const credentialNameSchema = z.string().trim().min(1, "Dați un nume conexiunii.").max(80);
