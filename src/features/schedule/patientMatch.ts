// Which patient record on a shared phone a receptionist booking belongs to.
//
// A phone is a contact, not an identity: a parent books for a child from the
// same number, a son for his mother. Matching by phone alone put a child's
// appointment on the parent's record (or renamed the parent's stub to the
// child). Receptionist bookings therefore also match the NAME the caller just
// confirmed in the read-back, tolerating speech-to-text slips in long words.
// Staff bookings keep matching by phone (appointments.ts).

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

export type PhoneRecord = { id: string; full_name: string; date_of_birth: string | Date | null };

const isoDay = (d: string | Date) => new Date(d).toISOString().slice(0, 10);

/**
 * The record on this phone that is the named person, or null for a new one.
 * A known birth date that differs rules a record out (father and son with
 * the same name).
 */
export function pickPatientRecord(rows: PhoneRecord[], name: string, dateOfBirth?: string | null): string | null {
  for (const row of rows) {
    if (!samePerson(row.full_name, name)) continue;
    if (dateOfBirth && row.date_of_birth && isoDay(row.date_of_birth) !== dateOfBirth) continue;
    return row.id;
  }
  return null;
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
