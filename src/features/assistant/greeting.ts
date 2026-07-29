// How the assistant addresses and greets the doctor. Pure and client-safe:
// the chat panel composes the opening line in the browser, while the system
// prompt on the server reads the same honorific — so the greeting and every
// reply after it address the doctor identically.
//
// Kept out of server/config.ts because that module is "server-only"; a client
// component cannot call into it.

export type Honorific = "none" | "domn" | "doamna";

// Romanian medical address is gendered, and nothing in the schema records
// gender. This is therefore a STATED preference (Profil → Asistent), never
// inferred from a name — guessing would misaddress real people.
export function honorificPhrase(honorific: Honorific): string | null {
  if (honorific === "domn") return "domnule doctor";
  if (honorific === "doamna") return "doamnă doctor";
  return null;
}

// The line the panel opens with, before the doctor has typed anything.
//
// It is composed here rather than requested from the model on purpose: a
// greeting is fixed text, so paying a round trip and tokens for it would add
// latency to the one moment the panel should feel instant — and a generated
// greeting could drift from the configured name or honorific.
export function buildGreeting(input: {
  assistantName: string;
  honorific: Honorific;
  /** Surname preferred; may be empty when Clerk has no name on file. */
  doctorName?: string | null;
}): string {
  const phrase = honorificPhrase(input.honorific);
  const name = input.doctorName?.trim();

  const salutation = phrase
    ? // "Bună ziua, domnule doctor Popescu!" — the honorific carries the
      // title, so the name follows bare.
      `Bună ziua, ${phrase}${name ? ` ${name}` : ""}!`
    : name
      ? `Bună ziua, dr. ${name}!`
      : "Bună ziua!";

  return `${salutation} Sunt ${input.assistantName}, asistentul dumneavoastră automat. Vă pot ajuta cu programul și intervalele libere, pacienții dumneavoastră — istoric, analize, programări —, follow-up-urile, facturile și informațiile despre cabinet. Caut, rezum și pregătesc acțiuni pe care le confirmați dumneavoastră.

Cu ce începem?`;
}
