import { brandedEmail, calloutRow, detailsRow, escapeHtml, introRow, noteRow } from "@/lib/email/branded";
import {
  day,
  dayShort,
  phoneLinkHtml,
  practiceSignatureRow,
  time,
  whyYou,
} from "@/features/schedule/confirmation-email";

// The e-mails of a changed Programare (ticket #70, spec #65): a move (the new
// time first, the old one apart, so the patient does not come at the old one)
// and a cancellation. Same frame and rules as the confirmation: they speak for
// the CABINET; no Date clinice (the visit type's name and the time only); a
// reply is not read, so they send the patient to the cabinet's phone; every
// value a person typed is escaped.

const AUTO = "Acest e-mail este trimis automat, iar un răspuns la el nu este citit.";

/** The cabinet's phone (already HTML or text), or no phone: how to change it again. */
function changeLine(phone: string | null, question: string): string {
  return phone
    ? `${question} Sunați la cabinet, la ${phone}, ca să mutați sau să anulați programarea. ${AUTO}`
    : `${question} Vă rugăm să anunțați cabinetul, ca să mutați sau să anulați programarea. ${AUTO}`;
}

type ChangeInput = {
  practiceName: string;
  /** Who the e-mail greets: the patient, or a minor's Aparținător. */
  patientName?: string | null;
  /** A minor (spec #1, D10): the child the appointment is for, by first name. */
  forChild?: string | null;
  startsAt: Date;
  physicianName: string;
  visitTypeName: string;
  /** The cabinet's phone; null when it has none. */
  practicePhone?: string | null;
  assetBase?: string;
};

export type AppointmentMovedInput = ChangeInput & {
  /** The time it was at before the move. */
  previousStartsAt: Date;
  /** The cabinet's address, one line; null when it has none. */
  address?: string | null;
};

export type AppointmentCancelledInput = ChangeInput;

export type AppointmentChangeEmail = { subject: string; preheader: string; text: string; html: string };

function common(input: ChangeInput) {
  const practice = input.practiceName.trim();
  const name = input.patientName?.trim() || null;
  const child = input.forChild?.trim() || null;
  const phone = input.practicePhone?.trim() || null;
  return {
    practice,
    name,
    child,
    phone,
    forWhom: child ? ` pentru ${child}` : "",
    whose: child ? `pentru ${child}` : "dumneavoastră",
    greeting: name ? `Bună ziua, ${name},` : "Bună ziua,",
    title: name ? `Bună ziua, ${escapeHtml(name)}` : "Bună ziua",
  };
}

function compose(v: {
  c: ReturnType<typeof common>;
  eyebrow: string;
  subject: string;
  preheader: string;
  intro: string;
  heading: string;
  details: [string, string][];
  /** Text form of the block between the details and the note, if any. */
  asideText?: string;
  asideHtml?: string;
  note: (phone: string | null) => string;
  /** The footer's "why you receive this" line; the confirmation's by default. */
  why?: (practice: string, child: string | null) => string;
  assetBase?: string;
}): AppointmentChangeEmail {
  const { c } = v;
  const e = escapeHtml;
  const footerLine = "Mesaj trimis prin NeuralMed în numele cabinetului.";
  const why = v.why ?? whyYou;

  const text = [
    c.greeting,
    "",
    v.intro,
    "",
    ...v.details.map(([label, value]) => `${label}: ${value}`),
    ...(v.asideText ? ["", v.asideText] : []),
    "",
    v.note(c.phone),
    "",
    "Cu stimă,",
    c.practice,
    "",
    `${why(c.practice, c.child)} ${footerLine}`,
  ].join("\n");

  const rows = `${introRow({ eyebrow: v.eyebrow, title: c.title, intro: e(v.intro) })}${detailsRow({
    heading: v.heading,
    rows: v.details.map(([label, value]) => [label, e(value)]),
    top: 0,
  })}${v.asideHtml ?? ""}${noteRow(v.note(phoneLinkHtml(c.phone)))}${practiceSignatureRow(c.practice)}`;

  const html = brandedEmail({
    title: `${v.eyebrow} · ${e(c.practice)}`,
    preheader: e(v.preheader),
    tag: e(c.practice),
    rows,
    assetBase: v.assetBase,
    footer: [`${why(e(c.practice), c.child && e(c.child))} ${footerLine}`],
  });

  return { subject: v.subject, preheader: v.preheader, text, html };
}

/** The Programare moved: the new time with the Medic and the address, and the old time, no longer valid. */
export function appointmentMovedEmail(input: AppointmentMovedInput): AppointmentChangeEmail {
  const c = common(input);
  const address = input.address?.trim() || null;
  const when = (d: Date) => `${dayShort(d)}, ora ${time(d)}`;
  const oldWhen = `${day(input.previousStartsAt)}, ora ${time(input.previousStartsAt)}`;
  const oldLabel = "Ora veche nu mai este valabilă";
  return compose({
    c,
    eyebrow: "Programare mutată",
    subject: `Programare mutată${c.forWhom}: ${when(input.startsAt)}, la ${c.practice}`,
    preheader: `Noua oră: ${when(input.startsAt)}. Nu mai veniți ${when(input.previousStartsAt)}.`,
    intro: `Programarea ${c.whose} la ${c.practice} a fost mutată. Vă așteptăm la noua oră.`,
    heading: "Programarea nouă",
    details: [
      ["Ziua", day(input.startsAt)],
      ["Ora", time(input.startsAt)],
      ["Medic", input.physicianName],
      ["Tipul vizitei", input.visitTypeName],
      ...(address ? [["Adresa", address] as [string, string]] : []),
    ],
    asideText: `${oldLabel}: ${oldWhen}`,
    asideHtml: calloutRow({ label: oldLabel, body: escapeHtml(oldWhen), tone: "warning" }),
    note: (phone) => changeLine(phone, "Nu puteți ajunge la noua oră?"),
    assetBase: input.assetBase,
  });
}

/** The Programare cancelled: which one it was, and the phone for a new one. */
export function appointmentCancelledEmail(input: AppointmentCancelledInput): AppointmentChangeEmail {
  const c = common(input);
  const when = `${dayShort(input.startsAt)}, ora ${time(input.startsAt)}`;
  return compose({
    c,
    eyebrow: "Programare anulată",
    subject: `Programare anulată${c.forWhom}: ${when}, la ${c.practice}`,
    preheader: `Programarea cu ${input.physicianName} nu mai are loc.`,
    intro: `Programarea ${c.whose} la ${c.practice} a fost anulată.`,
    heading: "Programarea anulată",
    details: [
      ["Ziua", day(input.startsAt)],
      ["Ora", time(input.startsAt)],
      ["Medic", input.physicianName],
      ["Tipul vizitei", input.visitTypeName],
    ],
    note: (phone) =>
      phone
        ? `Doriți o nouă programare? Sunați la cabinet, la ${phone}. ${AUTO}`
        : `Doriți o nouă programare? Vă rugăm să contactați cabinetul. ${AUTO}`,
    // The Programare is gone: not "aveți o programare".
    why: (practice, child) =>
      child
        ? `Primiți acest e-mail ca aparținător al lui ${child}, a cărui programare la ${practice} a fost anulată.`
        : `Primiți acest e-mail pentru că programarea dumneavoastră la ${practice} a fost anulată.`,
    assetBase: input.assetBase,
  });
}
