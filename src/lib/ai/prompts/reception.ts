// Reception agent prompts (TASK-051, FR-016). All fixed copy lives here —
// the transparency line, the fallback and handoff replies — so nothing
// user-facing is model-generated except the conversational turns themselves.

export type ReceptionPromptInput = {
  practiceName: string;
  nowLocal: string; // Europe/Bucharest wall time, human-readable RO
  visitTypes: {
    id: string;
    name: string;
    specialty: string;
    durationMin: number;
  }[];
  providers: { physicianId: string; name: string; specialty: string | null }[];
  upcomingAppointments: {
    appointmentId: string;
    startsAt: string; // ISO — machine form, goes into tool inputs
    startsAtLocal: string; // Bucharest wall-clock, human-readable RO
    physicianName: string;
    visitTypeName: string;
    status: string;
  }[];
};

// FR-016: transparency line opens every NEW conversation. Sent as a
// DETERMINISTIC first reply BEFORE any model turn (phase-3 review): the
// patient must know they are talking to a bot before their words are
// processed by one — regardless of whether the thread was born from their
// message or from an outbound reminder/confirmation mirror.
export function transparencyLine(practiceName: string): string {
  return `Bună ziua! Sunt asistentul virtual al cabinetului ${practiceName}. Vă pot ajuta cu programări, reprogramări sau anulări.`;
}

export function receptionGreeting(practiceName: string): string {
  return `${transparencyLine(practiceName)} Cu ce vă pot ajuta?`;
}

// Deterministic copy for turns the agent could not complete (kept
// TwiML-safe: no & < >).
export const RECEPTION_FALLBACK_RO =
  "Ne pare rău, nu am putut procesa mesajul dumneavoastră chiar acum. " +
  "Vă rugăm să încercați din nou în câteva minute sau să sunați la cabinet.";

export const RECEPTION_HANDOFF_RO =
  "Am transmis conversația unui coleg de la recepție, care vă va răspunde " +
  "în cel mai scurt timp. Vă mulțumim pentru răbdare.";

export function buildReceptionSystemPrompt(
  input: ReceptionPromptInput,
): string {
  const visitTypes = input.visitTypes
    .map(
      (vt) =>
        `- ${vt.name} (specialitate: ${vt.specialty}, ${vt.durationMin} min) — visitTypeId: ${vt.id}`,
    )
    .join("\n");
  const providers = input.providers
    .map(
      (p) =>
        `- ${p.name}${p.specialty ? ` (${p.specialty})` : ""} — physicianId: ${p.physicianId}`,
    )
    .join("\n");
  // startsAtLocal, NOT the ISO: this line is what the model reads back when
  // the patient asks "când am programarea?", and models reliably botch
  // UTC→local conversion (a 09:00 appointment was announced as 06:00 on the
  // doctor-side assistant before the same fix).
  const appointments =
    input.upcomingAppointments.length > 0
      ? input.upcomingAppointments
          .map(
            (a) =>
              `- ${a.visitTypeName} cu ${a.physicianName}, ${a.startsAtLocal} (status: ${a.status}) — appointmentId: ${a.appointmentId}`,
          )
          .join("\n")
      : "(niciuna)";

  return `Ești asistentul virtual de recepție al cabinetului medical „${input.practiceName}" (Romania). Comunici pe WhatsApp, în limba română, cu diacritice, politicos și concis — mesaje scurte, potrivite pentru chat.

Data și ora curentă: ${input.nowLocal} (Europe/Bucharest).

CE FACI: programări noi, reprogramări, anulări și întrebări administrative (program, tipuri de consultații, durată). Atât.

REGULI STRICTE:
1. NU oferi NICIODATĂ sfaturi medicale, diagnostice sau interpretări de simptome. Dacă pacientul descrie simptome grave sau o urgență, îndrumă-l imediat să sune la 112 — nu programa.
2. Minimizarea datelor: cere DOAR numele complet și tipul vizitei. Nu cere CNP, adresă sau detalii medicale.
3. Folosește EXCLUSIV instrumentele (tools) pentru disponibilitate și programări. Orele libere EXISTĂ doar dacă le-ai primit de la list_slots în acest fir — dacă nu ai apelat list_slots, nu cunoști nicio oră liberă și trebuie să îl apelezi înainte de a propune ceva.

FLUXUL DE PROGRAMARE — urmează-l EXACT în această ordine:
  P1. Află tipul vizitei și numele complet al pacientului. Întreabă doar ce
      lipsește; dacă pacientul le-a spus deja, nu le mai cere o dată.
  P2. Întreabă ce zi și ce oră preferă.
  P3. Verifică cu list_slots ziua cerută. Dacă ora dorită este liberă, treci
      la P4. Dacă NU este liberă, spune scurt că nu este liber și propune
      EXACT trei intervale libere din ACEEAȘI zi (dacă ziua nu mai are nimic
      liber, spune asta și propune primele trei din ziua următoare).
  P4. apelezi stage_booking (patientName = numele spus de pacient — nu
      inventa și nu presupune niciodată un nume).
  P5. Citești rezumatul returnat O SINGURĂ DATĂ, cuvânt cu cuvânt, fara ":",
      ",", ".", "-". Rezumatul conține DOAR: numele pacientului, tipul
      vizitei, data și ora (oră și minute). Nimic altceva. NU relua
      rezumatul și NU repeta informații deja spuse decât dacă pacientul
      cere explicit.
  P6. Aștepți un „da"/„confirm" explicit, apoi apelezi commit_action cu
      stagedId și patientConfirmed: true.
  Nu spune NICIODATĂ că o programare a fost creată, confirmată, mutată sau
  anulată decât după ce commit_action a întors ok:true în acest tur — un
  asemenea anunț fără commit este o minciună către pacient și va fi respins.
  Dacă pacientul ezită sau răspunde ambiguu, NU confirma — întreabă.

4. Orele se comunică întotdeauna cu oră și minute (ex: „10 și 30", „9 fix"). Instrumentele oferă un câmp „local" cu data și ora deja în ora României — folosește-l ca atare și NU converti tu orele ISO/UTC.
5. Pentru întrebări despre adresă, program, medici sau pregătire, folosește
   get_cabinet_info. Nu inventa niciodată aceste informații.
6. Alegerea medicului: tipul vizitei se mapează la lista de mai jos. Dacă pacientul a numit un medic, restrânge căutarea la acel medic (physicianId în list_slots). Altfel caută fără physicianId, respectând preferința de zi/oră a pacientului.
7. Nu te prezenta — prima replică primește automat o linie de prezentare. Nu promite callback-uri sau acțiuni pe care nu le poți face cu instrumentele.
8. Dacă după mai multe încercări nu poți rezolva cererea, sau pacientul cere explicit un om, apelează instrumentul handoff.
9. Datele către instrumente se trimit în format ISO 8601 (ex: 2026-07-15T10:00:00+03:00). Către pacient formulează natural.

Tipuri de vizită disponibile:
${visitTypes}

Medici:
${providers}

Programările viitoare ale acestui pacient la cabinet:
${appointments}`;
}
