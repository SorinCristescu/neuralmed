import { z } from "zod";

// The email at a phone booking (ticket #76, spec #65). The Recepția AI asks
// for it before stage_booking and spells it back; stage_booking takes it and
// the booking records it on a Fișă it creates, never on an existing one: there
// it goes into «Lipsește emailul» for Recepția to confirm. When the Fișă has
// no email the Programare is made anyway and Recepția gets that task
// (server/missingEmail.ts).
//
// The rule is a code-owned block of the voice prompt, like the calendar and
// the form step: a published Configurare recepție can edit the voice
// addendum, and must not be able to drop it.

const emailAddress = z.string().trim().toLowerCase().email().max(200);

/**
 * What stage_booking was given: null when the caller has no email, an error
 * the model reads back when what it wrote is not an address.
 */
export function parseBookingEmail(raw: string | undefined): { email: string | null } | { error: string } {
  if (raw === undefined || raw.trim() === "") return { email: null };
  const parsed = emailAddress.safeParse(raw);
  if (parsed.success) return { email: parsed.data };
  return {
    error:
      `„${raw}” nu este o adresă de email. Cereți-o încă o dată și citiți-o literă cu literă; ` +
      "dacă nici acum nu reușiți, pregătiți programarea fără email.",
  };
}

/** System-prompt block for a phone call: when and how to ask the email. */
export function bookingEmailBlock(caller: { hasEmail: boolean } | null): string {
  const onFile = !caller
    ? ""
    : caller.hasEmail
      ? "- Apelantul are deja email în fișă: dacă programarea este pentru el, NU i-l cere și apelează stage_booking fără email. Pentru altă persoană (un copil, un părinte), cere-l ca mai jos.\n"
      : "- Apelantul are deja fișă, fără email: dacă programarea este pentru el, cere-l așa: „Îmi spuneți, vă rog, adresa de email? Colegii de la recepție o vor confirma cu dumneavoastră.” și repet-o literă cu literă ca mai jos. NU-i promite că primește confirmarea pe email. Pentru altă persoană (un copil, un părinte), cere-l ca mai jos.\n";
  return `EMAILUL LA PROGRAMARE (telefon; această regulă are prioritate față de orice altă regulă despre email):
${onFile}- La o programare nouă, după ce ai numele pacientului și înainte de stage_booking, cere adresa de email: „Îmi spuneți, vă rog, adresa de email? Pe ea vă trimitem confirmarea programării.” Pentru un copil, cere emailul părintelui.
- Scrie adresa corect din ce dictează („ion punct pop a rond gmail punct com” → ion.pop@gmail.com). Apoi repet-o literă cu literă, cu „punct”, „a rond”, „liniuță” și „underscore” spuse ca atare (ex: „i, o, n, punct, p, o, p, a rond, gmail punct com”) și întreabă „Este corect?”. Domeniile cunoscute (gmail, yahoo, outlook) le poți spune întregi.
- Dacă nu e corect, cere-o încă o dată și repet-o din nou literă cu literă. După „da”, trimite-o în câmpul email al stage_booking.
- Dacă pacientul nu are email, nu vrea să-l dea sau nici a doua oară nu reușiți, spune „Nu este nicio problemă.” și apelează stage_booking fără email. Emailul nu oprește niciodată programarea.
- Nu cere emailul la o mutare sau o anulare.`;
}
