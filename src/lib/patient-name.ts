// Patient name parts (0053). Romanian records are written "Prenume Nume" —
// given name first — which is the order every writer in this app has used, so
// the first whitespace token is the given name and the remainder the family
// name ("Ana Maria Popescu" → "Ana" / "Maria Popescu": a compound given name
// is indistinguishable from a compound surname without asking, and the staff
// form is where the two are asked separately).
//
// Callers that only ever hold a single spoken string (reception booking) use
// this to populate the parts; familyName is null rather than "" when absent,
// so `concat_ws` in the DB trigger reproduces the original string exactly.
export function splitPatientName(fullName: string): {
  firstName: string;
  familyName: string | null;
} {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  return {
    firstName: parts[0] ?? "",
    familyName: parts.length > 1 ? parts.slice(1).join(" ") : null,
  };
}
