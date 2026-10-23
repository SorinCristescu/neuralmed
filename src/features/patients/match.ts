// Potrivirea pacientului (spec #1, D2): whether a person coming in now is a
// patient the cabinet already has. The rules live here and nowhere else.
//
// Which patient record on a shared phone a booking belongs to.
//
// A phone is a contact, not an identity: a parent books for a child from the
// same number, a son for his mother. Matching by phone alone put a child's
// appointment on the parent's record (or renamed the parent's stub to the
// child). Receptionist bookings therefore also match the NAME the caller just
// confirmed in the read-back, tolerating speech-to-text slips in long words.
// Staff bookings keep matching by phone (appointments.ts).

import { toE164 } from "@/lib/phone";

function words(name: string): string[] {
  return name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[b.length];
}

// Short words must match exactly: "Mara" and "Maria" are two people.
function close(a: string, b: string): boolean {
  if (a === b) return true;
  const shortest = Math.min(a.length, b.length);
  if (shortest < 5) return false;
  return editDistance(a, b) <= (shortest >= 8 ? 2 : 1);
}

/**
 * Same person: every word of the shorter name has its own close counterpart
 * in the longer one ("Ion" ~ "Ion Popescu", "Popesco Ion" ~ "Ion Popescu").
 * Part of Potrivirea pacientului (spec #1): case, diacritics and word order
 * never matter, a slip in a long word is tolerated.
 */
export function samePerson(stored: string, stated: string): boolean {
  const a = words(stored);
  const b = words(stated);
  if (a.length === 0 || b.length === 0) return false;
  const [small, big] = a.length <= b.length ? [a, b] : [b, a];
  const used = new Set<number>();
  for (const w of small) {
    const i = big.findIndex((x, j) => !used.has(j) && close(w, x));
    if (i < 0) return false;
    used.add(i);
  }
  return true;
}

/**
 * The stricter check for linking a caller to an existing record (identity):
 * every word of the STORED name is said exactly (case, diacritics and order
 * aside), so "Ion" alone never unlocks "Ion Popescu", and a one-word record
 * only matches that one word.
 */
export function sameFullName(stored: string, stated: string): boolean {
  const a = words(stored);
  const b = words(stated);
  if (a.length === 0 || b.length === 0) return false;
  if (a.length === 1) return b.length === 1 && a[0] === b[0];
  const said = new Set(b);
  return a.every((w) => said.has(w));
}

const isoDay = (d: string | Date) => new Date(d).toISOString().slice(0, 10);

/** The same words, in any order, without diacritics. */
function sameWords(a: string, b: string): boolean {
  const x = words(a).sort().join(" ");
  return x !== "" && x === words(b).sort().join(" ");
}

/** A record the matcher looks at: on the caller's phone, or holding the CNP. */
export type MatchRow = {
  id: string;
  full_name: string;
  cnp: string | null;
  date_of_birth: string | Date | null;
  /** Found by the phone (false: found only by the CNP). */
  onPhone: boolean;
};

export type MatchPerson = { fullName: string; cnp?: string | null; dateOfBirth?: string | null };

/**
 * Why a person must choose: the phone is someone else's, several records
 * carry the name, or (no phone) a phone-less record has the very same name.
 */
export type MatchReason = "same-phone" | "ambiguous" | "same-name";

export type MatchDecision =
  | { kind: "sure"; id: string }
  /**
   * A person must choose. "same-phone": the number belongs to someone else
   * (a parent, a child); "ambiguous": several records carry the name.
   */
  | { kind: "candidates"; reason: MatchReason; ids: string[] }
  | { kind: "none" };

/**
 * D2: a CNP decides; otherwise the phone AND the name; the phone alone never
 * decides. A record whose CNP or birth date differs is never the person.
 */
export function decideMatch(rows: MatchRow[], person: MatchPerson): MatchDecision {
  const cnp = person.cnp || null;
  if (cnp) {
    const byCnp = rows.find((r) => r.cnp === cnp);
    if (byCnp) return { kind: "sure", id: byCnp.id };
  }
  const onPhone = rows.filter((r) => r.onPhone);
  const named = onPhone.filter(
    (r) =>
      samePerson(r.full_name, person.fullName) &&
      !(cnp && r.cnp && r.cnp !== cnp) &&
      !(person.dateOfBirth && r.date_of_birth && isoDay(r.date_of_birth) !== person.dateOfBirth),
  );
  // The very same name wins over near ones ("Ion Pop" over "Ion Popa"), so a
  // record booked again under its own name is found, never duplicated.
  const exact = named.filter((r) => sameWords(r.full_name, person.fullName));
  if (exact.length === 1) return { kind: "sure", id: exact[0].id };
  if (exact.length > 1) return { kind: "candidates", reason: "ambiguous", ids: exact.map((r) => r.id) };
  if (named.length > 1) return { kind: "candidates", reason: "ambiguous", ids: named.map((r) => r.id) };
  // One near name: sure only when both are full names ("Ion Popesu" ~ "Ion
  // Popescu"). A lone first name ("Ion") fits a father and a son alike on a
  // shared phone, so it is a candidate, never a sure match.
  if (named.length === 1) {
    const full = words(named[0].full_name).length >= 2 && words(person.fullName).length >= 2;
    if (full) return { kind: "sure", id: named[0].id };
  }
  if (onPhone.length > 0) return { kind: "candidates", reason: "same-phone", ids: onPhone.map((r) => r.id) };
  return { kind: "none" };
}

/** Why the system flags a Posibil duplicat on its own (D14). */
export type DuplicateReason = "same-phone" | "same-name-dob";

export type DuplicateSubject = { fullName: string; phone: string | null; dateOfBirth: string | Date | null };

/**
 * Whether two patients of a cabinet may be one person (D14): the same phone
 * with a similar name, or the identical name with the same birth date. A
 * family sharing a phone (different names) is left alone. Null: no flag.
 */
export function duplicateReason(a: DuplicateSubject, b: DuplicateSubject): DuplicateReason | null {
  const phoneA = a.phone ? toE164(a.phone) : null;
  if (phoneA && phoneA === (b.phone ? toE164(b.phone) : null) && samePerson(a.fullName, b.fullName)) {
    return "same-phone";
  }
  if (
    a.dateOfBirth &&
    b.dateOfBirth &&
    isoDay(a.dateOfBirth) === isoDay(b.dateOfBirth) &&
    sameWords(a.fullName, b.fullName)
  ) {
    return "same-name-dob";
  }
  return null;
}

/** An unlinked record a verified phone or email reaches (Legarea contului). */
export type AccountCandidate = {
  id: string;
  fullName: string;
  dateOfBirth: string | Date | null;
  practiceId: string;
};

export type AccountLinkDecision = { kind: "bind"; id: string } | { kind: "ask" } | { kind: "none" };

/**
 * Which record a portal account links to (D13). candidates: oldest first.
 * Without what the person stated: the oldest record, when every record on
 * the contact carries its name (the same person; at another cabinet that
 * record is linked later, by the CNP) and no cabinet holds two. Any other
 * name on the contact — a family, even across cabinets — means asking. With
 * the full name and birth date: the oldest record both fit, never a guess.
 * Nothing fitting, a record without a birth date, or two records of one
 * cabinet fitting links nothing.
 */
export function chooseAccountRecord(
  candidates: AccountCandidate[],
  stated?: { fullName: string; dateOfBirth: string },
): AccountLinkDecision {
  const pool = stated
    ? candidates.filter(
        (c) =>
          sameFullName(c.fullName, stated.fullName) &&
          c.dateOfBirth !== null &&
          isoDay(c.dateOfBirth) === stated.dateOfBirth,
      )
    : candidates;
  const first = pool[0];
  if (!first) return { kind: "none" };
  const unsure =
    pool.filter((c) => c.practiceId === first.practiceId).length > 1 ||
    pool.some((c) => !sameWords(c.fullName, first.fullName));
  if (!unsure) return { kind: "bind", id: first.id };
  return stated ? { kind: "none" } : { kind: "ask" };
}

/**
 * Who the reception AI may take the caller to be (D8): the one adult on the
 * number. Several adults on it — a couple, a parent and a grown child — and
 * nobody is assumed (never "the oldest"): the agent asks who is calling and
 * for whom. A minor, or a ward with a guardian, is never the caller.
 */
export function callerOnNumber<T extends { dateOfBirth: string | Date | null; hasGuardian: boolean }>(
  patients: T[],
  now: Date = new Date(),
): { caller: T | null; others: T[] } {
  const adults = patients.filter((p) => !p.hasGuardian && !isMinorOn(p.dateOfBirth, now));
  if (adults.length !== 1) return { caller: null, others: patients };
  return { caller: adults[0], others: patients.filter((p) => p !== adults[0]) };
}

/** Under 18 on the given day. */
export function isMinorOn(dateOfBirth: string | Date | null, now: Date = new Date()): boolean {
  if (!dateOfBirth) return false;
  const born = new Date(dateOfBirth);
  if (Number.isNaN(born.getTime())) return false;
  const eighteen = new Date(born);
  eighteen.setFullYear(eighteen.getFullYear() + 18);
  return eighteen.getTime() > now.getTime();
}
