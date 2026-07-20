// Plain-language visit summary prompt (TASK-058, FR-024). The summary is
// generated STRICTLY from the confirmed note's fields — the prompt forbids
// new medical claims, advice, or interpretation, and summaryIsGrounded()
// backstops the highest-risk class (numbers: doses, values, durations) with
// a deterministic check before anything reaches the patient.

export type SummaryField = { label: string; value: string };

export const SUMMARY_SYSTEM = `Ești asistentul de comunicare al unui cabinet medical din România. Primești câmpurile CONFIRMATE ale unei note de consultație și scrii un rezumat scurt pentru pacient, pe înțelesul unui om fără pregătire medicală.

Reguli stricte:
- Folosește DOAR informațiile din câmpurile primite. Nu adăuga diagnostice, interpretări, sfaturi, recomandări sau asigurări care nu apar explicit în notă.
- Nu modifica doze, cantități, durate sau valori numerice — copiază-le exact.
- Nu specula despre cauze, evoluție sau gravitate.
- Ton cald, concret, respectuos — persoana a II-a plural (dumneavoastră).
- Fără termeni tehnici neexplicați; dacă nota folosește un termen medical, redă-l simplu, fără a adăuga informație nouă.
- Maximum 150 de cuvinte, fără formule de deschidere/închidere de tip scrisoare.
- Răspunde DOAR cu textul rezumatului, în limba română.`;

export function buildSummaryUserMessage(fields: SummaryField[]): string {
  const lines = fields
    .filter((f) => f.value.trim() !== "")
    .map((f) => `${f.label}: ${f.value}`);
  return `Câmpurile confirmate ale notei de consultație:\n\n${lines.join("\n")}`;
}

// Deterministic groundedness backstop: every number in the summary must
// appear among the note's values or labels (doses, tensiune, durate…). A
// summary that invents a number is the exact failure FR-024 forbids — the
// caller drops it rather than deliver it.
export function summaryIsGrounded(
  summary: string,
  fields: SummaryField[],
): boolean {
  const source = fields.map((f) => `${f.label} ${f.value}`).join(" ");
  const sourceNumbers = new Set(source.match(/\d+(?:[.,]\d+)?/g) ?? []);
  const summaryNumbers = summary.match(/\d+(?:[.,]\d+)?/g) ?? [];
  return summaryNumbers.every((n) => sourceNumbers.has(n));
}
