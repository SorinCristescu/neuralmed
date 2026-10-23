// Postgres errors reach us wrapped (drizzle's DrizzleQueryError keeps the
// driver error on `.cause`), so the SQLSTATE has to be looked for down the
// chain, not on the top-level error.

type PgError = { code?: string; constraint_name?: string; message?: string; cause?: unknown };

/** The unique constraint a write ran into (23505), or null for any other error. */
export function uniqueViolation(err: unknown): { constraint: string } | null {
  for (let e = err as PgError | undefined; e; e = e.cause as PgError | undefined) {
    if (e.code === "23505") return { constraint: `${e.constraint_name ?? ""} ${e.message ?? ""}` };
  }
  return null;
}
