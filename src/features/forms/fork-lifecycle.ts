// A cabinet's copy of a platform form, across archive and restore (7.6).
// Pure, so the rules are unit-tested; rollout.ts and archive.ts run them
// against the database.

export type RolloutTarget<T> =
  | { kind: "create" }
  | { kind: "retired" }
  | { kind: "live"; fork: T };

/**
 * Where «Activ în toate cabinetele» lands in one cabinet, given every copy of
 * the template the cabinet has (any status). The cabinet's archive wins: when
 * all its copies are archived, the rollout leaves it alone instead of making
 * a new copy on every platform save.
 */
export function pickRolloutTarget<T extends { status: string }>(forks: T[]): RolloutTarget<T> {
  if (forks.length === 0) return { kind: "create" };
  const live = forks.find((f) => f.status !== "archived");
  return live ? { kind: "live", fork: live } : { kind: "retired" };
}

/** «Restaurează»: back to active if it was ever published, otherwise a draft. */
export function restoredStatus(currentVersion: number): "active" | "draft" {
  return currentVersion > 0 ? "active" : "draft";
}
