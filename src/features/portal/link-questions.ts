import { isMinorOn, sameFullName } from "@/features/patients/match";

// Who the Pacienți on an account's email are (ticket #83). Pure: the server
// reads the candidates, this decides what links by itself and what the
// portal asks.
//
// A cabinet registers a Pacient with an email; the account that signs in
// with that (verified) email sees every unbound Pacient on it, at every
// cabinet. Records of one person link by themselves. A family on one address
// gives several people, and the portal asks „eu / în grija mea / nu-l
// cunosc” for each.

export type EmailCandidate = { id: string; fullName: string; dateOfBirth: string | null; practiceId: string };

/** One person: the records of every cabinet that registered them on this email. */
export type CandidatePerson = { fullName: string; dateOfBirth: string | null; minor: boolean; records: EmailCandidate[] };

const sameDay = (a: string | null, b: string | null) => !a || !b || a.slice(0, 10) === b.slice(0, 10);
const sameName = (a: string, b: string) => sameFullName(a, b) || sameFullName(b, a);

/** Group the records by person: the same name (either way round) and no conflicting birth date. */
export function groupByPerson(candidates: EmailCandidate[], now: Date = new Date()): CandidatePerson[] {
  const people: CandidatePerson[] = [];
  for (const c of candidates) {
    const p = people.find((x) => sameName(x.fullName, c.fullName) && sameDay(x.dateOfBirth, c.dateOfBirth));
    if (p) {
      p.records.push(c);
      p.dateOfBirth ??= c.dateOfBirth;
      p.minor = isMinorOn(p.dateOfBirth, now);
    } else {
      people.push({ fullName: c.fullName, dateOfBirth: c.dateOfBirth, minor: isMinorOn(c.dateOfBirth, now), records: [c] });
    }
  }
  return people;
}

/**
 * What links without asking: the records of the account holder.
 *   · The account already holds a record: further records of that same
 *     person (by name) are theirs too.
 *   · It holds none yet: when the email carries exactly one person, and that
 *     person is an adult, those records are the holder's. A lone minor is
 *     asked about: on a parent's email a child's record is far likelier than
 *     a child's own account.
 * Everyone else is a question.
 */
export function decideLinks(
  people: CandidatePerson[],
  holderNames: string[],
): { link: CandidatePerson[]; ask: CandidatePerson[] } {
  if (holderNames.length > 0) {
    const link = people.filter((p) => holderNames.some((n) => sameName(n, p.fullName)));
    return { link, ask: people.filter((p) => !link.includes(p)) };
  }
  if (people.length === 1 && !people[0].minor) return { link: people, ask: [] };
  return { link: [], ask: people };
}

export type LinkAnswer = "self" | "care" | "unknown";

/** At most one person can be „eu”, and only when the account holds no record yet. */
export function checkAnswers(answers: LinkAnswer[], holderHasRecord: boolean): string | null {
  const selves = answers.filter((a) => a === "self").length;
  if (selves > 1) return "Doar o singură persoană poate fi „eu”.";
  if (selves === 1 && holderHasRecord) return "Contul are deja fișa dumneavoastră. Alegeți „În grija mea” sau „Nu-l cunosc”.";
  return null;
}
