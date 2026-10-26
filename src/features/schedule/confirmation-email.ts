import { actionRow, BODY, brandedEmail, C, detailsRow, escapeHtml, introRow, noteRow, PAD, SANS } from "@/lib/email/branded";
import { formatAppTime } from "@/lib/datetime";

// The confirmation of a new Programare (ticket #69, spec #65): the day, the
// time, the Medic, the visit type and where the Cabinet is. It speaks for the
// CABINET, inside the NeuralMed frame. CONTENT RULE: no Date clinice — the
// visit type's name and the time only, never a reason or a diagnosis.
// A reply is not read (the sender is programari@, no inbox behind it), so the
// e-mail sends the patient to the cabinet's phone. Everything a person typed
// (names, the address, the visit type) is escaped.

export type AppointmentConfirmationInput = {
  practiceName: string;
  /** Who the e-mail greets: the patient, or a minor's Aparținător. */
  patientName?: string | null;
  /** A minor (spec #1, D10): the child the appointment is for, by first name. */
  forChild?: string | null;
  startsAt: Date;
  physicianName: string;
  visitTypeName: string;
  /** The cabinet's address, one line; null when the cabinet has none. */
  address?: string | null;
  /** The cabinet's phone, for a change or a question; null when it has none. */
  practicePhone?: string | null;
  /** The Programare's page (/programare/<key>), to confirm, move or cancel; null when no key was minted. */
  pageUrl?: string | null;
  assetBase?: string;
};

export type AppointmentConfirmationEmail = { subject: string; preheader: string; text: string; html: string };

// Shared with the move and cancellation e-mails (change-email.ts).
export const day = (d: Date) => formatAppTime(d, "EEEE, d MMMM yyyy");
export const dayShort = (d: Date) => formatAppTime(d, "EEEE, d MMMM");
export const time = (d: Date) => formatAppTime(d, "HH:mm");

/** Why this inbox: a minor's appointment reaches the Aparținător. */
export function whyYou(practice: string, child: string | null): string {
  return child
    ? `Primiți acest e-mail ca aparținător pentru ${child}, care are o programare la ${practice}.`
    : `Primiți acest e-mail pentru că aveți o programare la ${practice}.`;
}

/** The cabinet's phone as a tel: link; null when it has none. */
export function phoneLinkHtml(phone: string | null): string | null {
  const e = escapeHtml;
  return phone
    ? `<a href="tel:${e(phone.replace(/[^\d+]/g, ""))}" style="color:${C.primary};text-decoration:underline;white-space:nowrap;">${e(phone)}</a>`
    : null;
}

/** «Cu stimă, Cabinet X»: the cabinet signs, escaped. */
export function practiceSignatureRow(practice: string): string {
  return `
        <tr>
          <td style="${PAD}padding-top:32px;padding-bottom:32px;">
            <p style="${BODY}margin:0;">Cu stimă,<br><span style="${SANS}font-weight:600;color:${C.foreground};">${escapeHtml(practice)}</span></p>
          </td>
        </tr>`;
}

export function appointmentConfirmationEmail(input: AppointmentConfirmationInput): AppointmentConfirmationEmail {
  const practice = input.practiceName.trim();
  const name = input.patientName?.trim() || null;
  const child = input.forChild?.trim() || null;
  const address = input.address?.trim() || null;
  const phone = input.practicePhone?.trim() || null;
  const forWhom = child ? ` pentru ${child}` : "";

  const subject = `Programare confirmată${forWhom}: ${dayShort(input.startsAt)}, ora ${time(input.startsAt)}, la ${practice}`;
  const preheader = `${input.visitTypeName}, cu ${input.physicianName}. Vă așteptăm la ${practice}.`;
  const intro = `Programarea ${child ? `pentru ${child}` : "dumneavoastră"} la ${practice} este confirmată.`;
  const details: [string, string][] = [
    ["Ziua", day(input.startsAt)],
    ["Ora", time(input.startsAt)],
    ["Medic", input.physicianName],
    ["Tipul vizitei", input.visitTypeName],
    ...(address ? [["Adresa", address] as [string, string]] : []),
  ];
  const pageUrl = input.pageUrl?.trim() || null;
  const ACTION = "Confirmați, mutați sau anulați";
  const AUTO = "Acest e-mail este trimis automat, iar un răspuns la el nu este citit.";
  const changeLine = (phoneHtml: string | null, where: "butonul" | "linkul") => {
    if (pageUrl) {
      const ask = phoneHtml ? `sunați la cabinet, la ${phoneHtml}` : "anunțați cabinetul";
      return `Nu mai puteți ajunge? Mutați sau anulați programarea din ${where} de mai sus. Pentru o întrebare, ${ask}. ${AUTO}`;
    }
    return phoneHtml
      ? `Nu mai puteți ajunge? Sunați la cabinet, la ${phoneHtml}, ca să mutați sau să anulați programarea. ${AUTO}`
      : `Nu mai puteți ajunge? Vă rugăm să anunțați cabinetul, ca să mutați sau să anulați programarea. ${AUTO}`;
  };

  const text = [
    name ? `Bună ziua, ${name},` : "Bună ziua,",
    "",
    intro,
    "",
    ...details.map(([label, value]) => `${label}: ${value}`),
    "",
    ...(pageUrl ? [`${ACTION}: ${pageUrl}`, ""] : []),
    changeLine(phone, "linkul"),
    "",
    "Cu stimă,",
    practice,
    "",
    `${whyYou(practice, child)} Mesaj trimis prin NeuralMed în numele cabinetului.`,
  ].join("\n");

  const e = escapeHtml;
  const phoneHtml = phoneLinkHtml(phone);
  const rows = `${introRow({ eyebrow: "Programare confirmată", title: name ? `Bună ziua, ${e(name)}` : "Bună ziua", intro: e(intro) })}${detailsRow({
    heading: "Programarea",
    rows: details.map(([label, value]) => [label, e(value)]),
    top: 0,
  })}${pageUrl ? actionRow({ href: e(pageUrl), label: ACTION, top: 24 }) : ""}${noteRow(changeLine(phoneHtml, "butonul"))}${practiceSignatureRow(practice)}`;

  const html = brandedEmail({
    title: `Programare confirmată · ${e(practice)}`,
    preheader: e(preheader),
    tag: e(practice),
    rows,
    assetBase: input.assetBase,
    footer: [`${whyYou(e(practice), child && e(child))} Mesaj trimis prin NeuralMed în numele cabinetului.`],
  });

  return { subject, preheader, text, html };
}
