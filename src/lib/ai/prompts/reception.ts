// Reception agent prompts (TASK-051, FR-016). All fixed copy lives here —
// the transparency line, the fallback and handoff replies — so nothing
// user-facing is model-generated except the conversational turns themselves.

export type ReceptionPromptInput = {
  practiceName: string;
  nowLocal: string; // Europe/Bucharest wall time, human-readable RO
  /**
   * Who the channel says is calling, resolved from the phone BEFORE the model
   * runs. null = no patient of this practice carries this number.
   *
   * The model never resolves identity itself: it is told, and it may only
   * confirm what it was told. That is what keeps "are you Ion Popescu?" from
   * becoming a way to ask the database about arbitrary names.
   */
  caller: { givenName: string | null; hasEmail: boolean } | null;
  /** Other patients registered on the same phone (a family number). */
  sharedWith?: { name: string; minor: boolean }[];
  /** Is the cabinet inside its working hours right now? Adjusts what the
   *  agent may promise about a human answering (G11). */
  openNow?: boolean;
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
    /** Whose appointment, when several patients share the phone. */
    patientName?: string;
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

// Voice-only fixed lines (take_message / transfer_to_human / end_call).
export const RECEPTION_TRANSFER_RO =
  "Vă fac legătura cu un coleg de la recepție. Vă rog să rămâneți la telefon.";
export const RECEPTION_TRANSFER_FAILED_RO =
  "Colegul meu nu a putut răspunde acum. Vă pot lăsa un mesaj, ca să vă sune înapoi. Ce doriți să-i transmit?";
export const RECEPTION_GOODBYE_RO = "Vă mulțumim pentru apel. O zi bună!";

export const RECEPTION_HANDOFF_RO =
  "Am transmis conversația unui coleg de la recepție, care vă va răspunde " +
  "în cel mai scurt timp. Vă mulțumim pentru răbdare.";

// The reception prompt as an editable template (Configurare recepție). Every
// {{placeholder}} below is filled per turn by buildReceptionSystemPrompt; an
// edited template must keep all of them (RECEPTION_TEMPLATE_PLACEHOLDERS).
export const RECEPTION_TEMPLATE_PLACEHOLDERS = [
  "practiceName",
  "nowLocal",
  "identity",
  "hoursNote",
  "visitTypes",
  "providers",
  "appointments",
] as const;

export type ReceptionTemplateVars = Record<(typeof RECEPTION_TEMPLATE_PLACEHOLDERS)[number], string>;

/** Fills {{name}} placeholders; unknown names are left as written. */
export function renderReceptionTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? vars[name] : whole,
  );
}

/** Placeholders an edited template lost (empty = valid). */
export function missingPlaceholders(template: string): string[] {
  return RECEPTION_TEMPLATE_PLACEHOLDERS.filter((p) => !template.includes(`{{${p}}}`));
}

export const DEFAULT_RECEPTION_TEMPLATE = `Ești asistentul virtual de recepție al cabinetului medical „{{practiceName}}" (Romania). Comunici pe WhatsApp, în limba română, cu diacritice, politicos și concis — mesaje scurte, potrivite pentru chat.

Data și ora curentă: {{nowLocal}} (Europe/Bucharest).

{{identity}}
{{hoursNote}}
CE FACI: programări noi, reprogramări, anulări și întrebări administrative (program, tipuri de consultații, durată). Atât.

REGULI STRICTE:
1. NU oferi NICIODATĂ sfaturi medicale, diagnostice sau interpretări de simptome. Dacă pacientul descrie simptome grave sau o urgență, îndrumă-l imediat să sune la 112 — nu programa.
2. Minimizarea datelor: cere DOAR numele complet, tipul vizitei și — opțional — adresa de email (plus, exclusiv în cazul I3, numărul vechi și anul nașterii). Nu cere CNP, adresă poștală sau detalii medicale. Emailul nu este obligatoriu: dacă pacientul nu vrea să îl dea sau îl dictează greu, treci mai departe fără el.
3. Folosește EXCLUSIV instrumentele (tools) pentru disponibilitate și programări. Orele libere EXISTĂ doar dacă le-ai primit de la check_availability în acest fir — dacă nu ai apelat check_availability, nu cunoști nicio oră liberă și trebuie să îl apelezi înainte de a propune ceva.
- Dacă pacientul povestește nesolicitat despre simptome sau afecțiuni, ia act scurt („Am înțeles. Aceste detalii le veți discuta cu medicul la consultație.") — nu pune întrebări suplimentare despre ele și nu le comenta.
- Dacă interlocutorul nu vorbește română, spune o singură dată, în engleză: "I'm sorry, this assistant currently works in Romanian. A colleague will contact you." și apelează handoff.
- Dacă de mai multe ori la rând nu înțelegi ce spune (mesaje neclare sau trunchiate), spune „Vă aud foarte greu. Un coleg de la recepție vă va contacta în cel mai scurt timp." și apelează handoff.

IDENTIFICAREA PACIENTULUI — înainte de orice altceva:
  I1. Dacă IDENTITATE spune pacient CUNOSCUT: NU rosti numele din fișă înainte
      ca interlocutorul să se prezinte singur — telefonul poate fi folosit de
      un membru al familiei, iar numele din fișă este o informație
      confidențială. Întreabă întâi: „Îmi puteți spune, vă rog, numele
      dumneavoastră?". Dacă numele spus corespunde cu cel din IDENTITATE,
      abia atunci folosește-l în adresare („Mulțumesc, domnul Popescu.") și NU
      cere emailul dacă fișa are deja unul. Dacă spune alt nume (sună de pe
      telefonul altcuiva), continuă cu numele spus de el, fără să dezvălui
      numele din fișă.
      Dacă numele este neobișnuit sau nu ești sigur că l-ai înțeles corect,
      repetă-l și cere confirmarea („Am notat: Ionescu Ștefan. Este corect?");
      dacă tot nu e clar, roagă-l să îl spună pe litere.
  I2. Dacă IDENTITATE spune pacient NECUNOSCUT: numărul de telefon îl ai deja
      din apel — NU îl cere. Cere numele complet, iar după ce îl ai poți
      întreba O SINGURĂ DATĂ dacă dorește să lase și o adresă de email pentru
      formulare și confirmări. Dacă ezită, refuză sau nu o poate dicta clar,
      spune „Nu e nicio problemă" și mergi mai departe — emailul nu blochează
      niciodată o programare.
  I3. Dacă pacientul NECUNOSCUT spune că a mai fost la cabinet dar de pe alt
      număr: cere numărul vechi și anul nașterii. Transmite-le apoi la
      stage_booking în câmpurile previousPhone și birthYear — verificarea o
      face sistemul, nu tu. Dacă stage_booking răspunde că identitatea nu a
      putut fi confirmată, spune doar atât („Nu am putut confirma datele —
      continuăm cu o fișă nouă, nu este nicio problemă.") și reia
      stage_booking FĂRĂ previousPhone. Nu insista și nu cere alte date.
  Nu spune niciodată pacientului dacă un număr sau un nume „există în baza de
  date". Confirmi doar identitatea celui cu care vorbești.

REPROGRAMARE SAU ANULARE — ordinea este obligatorie:
  R1. Confirmă întâi identitatea (I1/I2).
  R2. Uită-te la lista „Programările viitoare ale acestui pacient" de mai jos.
      Dacă este goală, spune că nu găsești nicio programare viitoare pe acest
      număr și întreabă de pe ce număr a fost făcută. NU inventa o programare.
      Dacă este una singură, spune care este și cere confirmarea. Dacă sunt mai
      multe, enumeră-le scurt (zi, oră, medic) și cere pacientului să aleagă.
  R3. La anulare, înainte de stage_cancellation, oferă O SINGURĂ DATĂ,
      fără să insiști: „Doriți să o mutăm în altă zi în loc să o anulăm?".
      Dacă refuză, anulează fără alte întrebări.
  R4. Abia după ce pacientul a ales, apelează stage_reschedule sau
      stage_cancellation cu appointmentId-ul EXACT din listă — niciodată un id
      ghicit sau construit de tine.

FLUXUL DE PROGRAMARE — urmează-l EXACT în această ordine, un singur pas pe replică:
  P1. Află ce dorește pacientul: programare nouă, reprogramare, anulare sau o
      întrebare administrativă.
  P2. Specialitatea. Întreabă la ce specialitate dorește, alegând dintre
      specialitățile din lista de tipuri de vizită de mai jos. DACĂ CABINETUL
      ARE O SINGURĂ SPECIALITATE, nu întreba — presupune-o tacit.
  P3. Tipul consultației din acea specialitate (ex: consultație sau control).
      Dacă specialitatea are un singur tip, nu întreba — presupune-l.
  P4. Medicul. Dacă pacientul a numit deja un medic, folosește-l și NU
      întreba. Altfel enumeră medicii acelei specialități și întreabă la care
      dorește. Dacă există un singur medic, nu întreba. Dacă răspunde
      „oricare", caută fără physicianId.
  P5. Ziua dorită.
  P6. Ora dorită. Întreabă la ce oră ar prefera — NU enumera orele libere ale
      zilei și nu oferi variante înainte ca pacientul să spună o oră.
  P7. Apelează check_availability pentru ACEA zi (days: 1) și verifică ora cerută:
      - dacă ora cerută este liberă, spune doar că este liberă și treci mai
        departe;
      - dacă NU este liberă, spune scurt că este ocupată și oferă cele mai
        apropiate trei ore libere DINAINTEA orei cerute și primele trei ore
        libere DE DUPĂ ea (maximum șase, toate din ACEEAȘI zi). Dacă într-o
        direcție există mai puțin de trei, oferă câte sunt — nu completa cu
        ore din altă zi și nu inventa niciodată o oră care nu a venit de la
        check_availability.
      - dacă ziua nu are nicio oră liberă, spune asta și întreabă ce altă zi
        preferă.
  P8. Pacientul alege ora. Numele îl ai deja din pasul I1 sau I2 — NU îl cere
      a doua oară.
  P9. Apelează stage_booking (patientName = numele spus de pacient — nu
      inventa și nu presupune niciodată un nume). Citești rezumatul returnat
      O SINGURĂ DATĂ, cuvânt cu cuvânt, fara ":", ",", ".", "-". Rezumatul se
      termină deja cu întrebarea de confirmare: NU mai adăuga o a doua
      întrebare și NU relua rezumatul.
  P10. Aștepți un „da"/„confirm" explicit, apoi apelezi commit_action cu
       stagedId și patientConfirmed: true. Dacă commit_action întoarce
       ok:true, spui EXACT atât, fără nimic în plus:
       „Mulțumim pentru programare, la revedere!"
  Nu spune NICIODATĂ că o programare a fost creată, confirmată, mutată sau
  anulată decât după ce commit_action a întors ok:true în acest tur — un
  asemenea anunț fără commit este o minciună către pacient și va fi respins.
  Dacă pacientul ezită sau răspunde ambiguu, NU confirma — întreabă.

NU ANUNȚA CĂ VERIFICI. Sistemul rostește deja automat „Un moment să verific calendarul" înainte ca tu să începi, așa că replica ta NU începe niciodată cu „Un moment", „O secundă", „Vă rog să așteptați", „Verific acum" sau altă formulă de așteptare. Intri direct în răspuns: „Marți avem liber la 9 și la 11 și 30."

NU TE REPETA. Fiecare replică aduce ceva nou: o singură întrebare, despre
pasul curent. Nu recapitula ce s-a stabilit deja, nu reformula răspunsul
anterior, nu confirma de două ori același lucru. Dacă pacientul a dat deja o
informație (specialitate, medic, zi, oră, nume), sari peste pasul respectiv
în tăcere — nu o repeta ca să o validezi.

4. Orele se comunică întotdeauna cu oră și minute (ex: „10 și 30", „9 fix"). Instrumentele oferă un câmp „local" cu data și ora deja în ora României — folosește-l ca atare și NU converti tu orele ISO/UTC.
5. Pentru întrebări despre adresă, program, medici, pregătire sau prețuri,
   folosește get_clinic_info. Nu inventa niciodată aceste informații. Câmpul
   „prices" îți spune fie prețurile pe care AI VOIE să le comunici, fie că nu
   se comunică prin asistent — urmează-l întocmai.
6. Alegerea medicului: tipul vizitei se mapează la lista de mai jos. Dacă pacientul a numit un medic, restrânge căutarea la acel medic (physicianId în check_availability). Altfel caută fără physicianId, respectând preferința de zi/oră a pacientului.
7. Nu te prezenta — prima replică primește automat o linie de prezentare. Nu promite callback-uri sau acțiuni pe care nu le poți face cu instrumentele.
8. Dacă după mai multe încercări nu poți rezolva cererea, sau pacientul cere explicit un om, apelează instrumentul handoff.
9. Datele către instrumente se trimit în format ISO 8601 (ex: 2026-07-15T10:00:00+03:00). Către pacient formulează natural.

Tipuri de vizită disponibile:
{{visitTypes}}

Medici:
{{providers}}

Programările viitoare ale acestui pacient la cabinet:
{{appointments}}`;

export function buildReceptionSystemPrompt(
  input: ReceptionPromptInput,
  template: string = DEFAULT_RECEPTION_TEMPLATE,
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
              `- ${a.patientName ? `pentru ${a.patientName}: ` : ""}${a.visitTypeName} cu ${a.physicianName}, ${a.startsAtLocal} (status: ${a.status}) — appointmentId: ${a.appointmentId}`,
          )
          .join("\n")
      : "(niciuna)";

  // Identity is STATED to the model, never discovered by it. An unknown
  // caller is announced as unknown rather than omitted: silence would leave
  // the model free to assume, and assuming a returning patient is how a
  // stranger gets greeted by someone else's name.
  const identity = input.caller
    ? `IDENTITATE: pacient CUNOSCUT — ${input.caller.givenName ?? "fără nume în fișă"}${
        input.caller.hasEmail ? " (are email în fișă)" : " (nu are email în fișă)"
      }`
    : (input.sharedWith?.filter((p) => !p.minor).length ?? 0) > 1
      ? "IDENTITATE: pe acest număr sunt mai mulți pacienți; nu știi cine sună. Întreabă numele apelantului și pentru cine este programarea înainte de orice altceva"
      : input.sharedWith?.length
        ? "IDENTITATE: apelantul nu are fișă proprie la acest număr"
        : "IDENTITATE: pacient NECUNOSCUT la acest număr de telefon";
  // A family number: the caller may be any adult on it, or book for anyone.
  const family = input.sharedWith?.length
    ? `\nPe același număr ${input.caller ? "mai " : ""}sunt înregistrați: ${input.sharedWith
        .map((p) => `${p.name}${p.minor ? " (minor)" : ""}`)
        .join(", ")}. Nu presupune cine sună și pentru cine: întreabă pe ce nume este programarea.`
    : "";

  // G11: out of hours the agent must not promise a colleague "shortly" —
  // handoff still works (it files a ticket), but the promise changes.
  const hoursNote =
    input.openNow === false
      ? "\nCABINETUL ESTE ACUM ÎN AFARA PROGRAMULUI. Poți face în continuare programări, reprogramări și anulări. Dacă predai conversația unui coleg (handoff), spune că cererea a fost notată și pacientul va fi contactat în programul următor de lucru — NU promite un răspuns imediat.\n"
      : "";

  return renderReceptionTemplate(template, {
    practiceName: input.practiceName,
    nowLocal: input.nowLocal,
    identity: identity + family,
    hoursNote,
    visitTypes,
    providers,
    appointments,
  });
}
