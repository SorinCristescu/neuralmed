import "server-only";

import { asc, eq } from "drizzle-orm";

import {
  credentialSecretSchema,
  type CredentialSecret,
  type CredentialType,
} from "@/features/workflows/credentials";
import { NodeError } from "@/features/workflows/registry";
import { open, seal, SecretBoxError } from "@/lib/crypto/secretbox";
import { safeFetch } from "@/lib/net/safe-fetch";
import { db1 } from "@/lib/db/tier1/client";
import { workflowCredentials } from "@/lib/db/tier1/schema";

// Automatizări → Conexiuni (step 14): stored secrets for the HTTP and Slack
// nodes. Plaintext exists only in memory while a node runs (resolveSecret);
// nothing here returns it to a caller that could pass it to the browser.

export type CredentialSummary = { id: string; type: CredentialType; name: string; updatedAt: Date };

export async function listCredentials(): Promise<CredentialSummary[]> {
  const rows = await db1
    .select({ id: workflowCredentials.id, type: workflowCredentials.type, name: workflowCredentials.name, updatedAt: workflowCredentials.updatedAt })
    .from(workflowCredentials)
    .orderBy(asc(workflowCredentials.name));
  return rows.map((r) => ({ ...r, type: r.type as CredentialType }));
}

type Result = { ok: true; id: string } | { ok: false; message: string };

export async function createCredential(
  actor: string,
  input: { type: CredentialType; name: string; secret: unknown },
): Promise<Result> {
  const secret = credentialSecretSchema[input.type].safeParse(input.secret);
  if (!secret.success) return { ok: false, message: secret.error.issues[0]?.message ?? "Date invalide." };
  let sealed;
  try {
    sealed = seal(JSON.stringify(secret.data), input.type);
  } catch (err) {
    if (err instanceof SecretBoxError) return { ok: false, message: "Cheia de criptare nu este configurată pe server." };
    throw err;
  }
  const [row] = await db1
    .insert(workflowCredentials)
    .values({ type: input.type, name: input.name, ...sealed, createdBy: actor })
    .onConflictDoNothing({ target: workflowCredentials.name })
    .returning({ id: workflowCredentials.id });
  return row ? { ok: true, id: row.id } : { ok: false, message: "Există deja o conexiune cu acest nume." };
}

export async function renameCredential(id: string, name: string): Promise<Result> {
  try {
    const [row] = await db1
      .update(workflowCredentials)
      .set({ name })
      .where(eq(workflowCredentials.id, id))
      .returning({ id: workflowCredentials.id });
    return row ? { ok: true, id } : { ok: false, message: "Conexiunea nu există." };
  } catch {
    return { ok: false, message: "Există deja o conexiune cu acest nume." };
  }
}

export async function deleteCredential(id: string): Promise<boolean> {
  const rows = await db1.delete(workflowCredentials).where(eq(workflowCredentials.id, id)).returning({ id: workflowCredentials.id });
  return rows.length > 0;
}

/** The decrypted secret, for a node about to use it. Never return it from an action. */
export async function resolveSecret<T extends CredentialType>(id: string, type: T): Promise<CredentialSecret<T>> {
  const [row] = await db1.select().from(workflowCredentials).where(eq(workflowCredentials.id, id)).limit(1);
  if (!row || row.type !== type) throw new NodeError("Conexiunea aleasă nu mai există. Alegeți alta în setările pasului.");
  try {
    return credentialSecretSchema[type].parse(JSON.parse(open(row, row.type))) as CredentialSecret<T>;
  } catch (err) {
    if (err instanceof SecretBoxError) throw new NodeError(`Conexiunea „${row.name}” nu poate fi citită. Creați-o din nou.`);
    throw err;
  }
}

// "Testează": the secret opens; a Slack connection also posts a test line.
export async function testCredential(id: string): Promise<{ ok: boolean; message: string }> {
  const [row] = await db1.select({ type: workflowCredentials.type, name: workflowCredentials.name }).from(workflowCredentials).where(eq(workflowCredentials.id, id)).limit(1);
  if (!row) return { ok: false, message: "Conexiunea nu există." };
  try {
    if (row.type === "slack_webhook") {
      const { url } = await resolveSecret(id, "slack_webhook");
      const res = await safeFetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "Test din NeuralMed → Automatizări: conexiunea funcționează." }),
      });
      return res.status < 300
        ? { ok: true, message: "Mesajul de test a ajuns în Slack." }
        : { ok: false, message: `Slack a răspuns cu ${res.status}.` };
    }
    await resolveSecret(id, row.type as CredentialType);
    return { ok: true, message: "Cheia se citește corect." };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Testul a eșuat." };
  }
}
