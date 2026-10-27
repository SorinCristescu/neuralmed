import type { InvitationForm } from "@/features/onboarding/email";
import { actionRow, BODY, brandedEmail, C, calloutRow, detailsRow, escapeHtml, introRow, MONO, noteRow, PAD, SANS } from "@/lib/email/branded";
import { formatAppTime } from "@/lib/datetime";

// The memento a Pacient gets 24 h before a Programare (ticket #73, spec #65):
// ONE e-mail per Programare. It repeats the day, the time, the Medic, the
// visit type and the address, links to the Programare's page (confirm or
// cancel, ticket #71) and, only while some forms are still missing, lists
// them with their link, so the forms reminder is no longer a second e-mail.
//
// It speaks for the CABINET, inside the NeuralMed frame. CONTENT RULE: no Date
// clinice: the visit type's name, form titles and the time only. A reply is
// not read (programari@ has no inbox), so it points at the Cabinet's phone.
// Everything a person typed is escaped.

export type ReminderForms = {
  /** The forms link (/f/<key>, a fresh key minted for this e-mail), or the portal (#88). */
  link: string;
  via?: "link" | "portal";
  expiresAt: Date;
  /** Forms still to fill in through the link, consents first. */
  forms: InvitationForm[];
  /** Forms that can only be signed at the cabinet. */
  inOffice?: InvitationForm[];
};

export type AppointmentReminderInput = {
  practiceName: string;
  /** Who the e-mail greets: the patient, or a minor's Aparținător. */
  patientName?: string | null;
  /** A minor (spec #1, D10): the child the appointment is for, by first name. */
  forChild?: string | null;
  startsAt: Date;
  physicianName: string;
  visitTypeName: string;
  address?: string | null;
  practicePhone?: string | null;
  /** The Programare's page (/programare/<key>); null when no key was minted. */
  pageUrl?: string | null;
  /** The forms still missing; null or empty when everything is filled in. */
  forms?: ReminderForms | null;
  assetBase?: string;
};

export type AppointmentReminderEmail = { subject: string; preheader: string; text: string; html: string };

const day = (d: Date) => formatAppTime(d, "EEEE, d MMMM yyyy");
const dayShort = (d: Date) => formatAppTime(d, "EEEE, d MMMM");
const time = (d: Date) => formatAppTime(d, "HH:mm");
const date = (d: Date) => formatAppTime(d, "d MMMM yyyy");
const formsWord = (n: number) => (n === 1 ? "un formular" : `${n} formulare`);

const ACTION = "Confirmați prezența sau anulați";
const AUTO = "Acest e-mail este trimis automat, iar un răspuns la el nu este citit.";

export function appointmentReminderEmail(input: AppointmentReminderInput): AppointmentReminderEmail {
  const practice = input.practiceName.trim();
  const name = input.patientName?.trim() || null;
  const child = input.forChild?.trim() || null;
  const address = input.address?.trim() || null;
  const phone = input.practicePhone?.trim() || null;
  const pageUrl = input.pageUrl?.trim() || null;
  const forms = input.forms && input.forms.forms.length ? input.forms : null;
  const inOffice = forms?.inOffice ?? [];
  const forWhom = child ? ` pentru ${child}` : "";

  const subject = `Memento${forWhom}: ${dayShort(input.startsAt)}, ora ${time(input.startsAt)}, la ${practice}`;
  const preheader = forms
    ? `${input.visitTypeName}, cu ${input.physicianName}. Mai aveți ${formsWord(forms.forms.length)} de completat.`
    : `${input.visitTypeName}, cu ${input.physicianName}. Vă așteptăm la ${practice}.`;
  const intro = `Vă reamintim de programarea ${child ? `pentru ${child}` : "dumneavoastră"} la ${practice}.`;
  const details: [string, string][] = [
    ["Ziua", day(input.startsAt)],
    ["Ora", time(input.startsAt)],
    ["Medic", input.physicianName],
    ["Tipul vizitei", input.visitTypeName],
    ...(address ? [["Adresa", address] as [string, string]] : []),
  ];
  const formsIntro = forms ? `Mai aveți ${formsWord(forms.forms.length)} de completat înainte de consultație. Durează câteva minute.` : null;
  const inOfficeLine = inOffice.length ? `${inOffice.map((f) => f.title).join(", ")} se semnează la cabinet, înainte de consultație.` : null;
  const until = forms ? date(forms.expiresAt) : null;

  const changeLine = (phoneHtml: string | null, where: "butonul" | "linkul") => {
    if (pageUrl) {
      const move = phoneHtml ? `sunați la cabinet, la ${phoneHtml}` : "anunțați cabinetul";
      return `Nu mai puteți ajunge? Anulați programarea din ${where} de mai sus sau, ca să o mutați, ${move}. ${AUTO}`;
    }
    return phoneHtml
      ? `Nu mai puteți ajunge? Sunați la cabinet, la ${phoneHtml}, ca să mutați sau să anulați programarea. ${AUTO}`
      : `Nu mai puteți ajunge? Vă rugăm să anunțați cabinetul, ca să mutați sau să anulați programarea. ${AUTO}`;
  };
  // Why this inbox: a minor's appointment reaches the Aparținător.
  const whyYou = (p: string, c: string | null) =>
    c
      ? `Primiți acest e-mail ca aparținător pentru ${c}, care are o programare la ${p}.`
      : `Primiți acest e-mail pentru că aveți o programare la ${p}.`;
  const personal = forms ? " Linkurile sunt personale: nu le redirecționați." : "";

  const text = [
    name ? `Bună ziua, ${name},` : "Bună ziua,",
    "",
    intro,
    "",
    ...details.map(([label, value]) => `${label}: ${value}`),
    "",
    ...(pageUrl ? [`${ACTION}: ${pageUrl}`, ""] : []),
    ...(forms
      ? [
          formsIntro!,
          "",
          ...forms.forms.map((f, i) => `${String(i + 1).padStart(2, "0")}. ${f.title}${f.about ? ` — ${f.about}` : ""}`),
          "",
          `Completați formularele aici: ${forms.link}`,
          forms.via === "portal" ? "În portalul pacientului: intrați cu un cod pe email, fără parolă." : `Link personal, valabil până pe ${until}.`,
          ...(inOfficeLine ? [inOfficeLine] : []),
          "",
        ]
      : []),
    changeLine(phone, "linkul"),
    "",
    "Cu stimă,",
    practice,
    "",
    `${whyYou(practice, child)}${personal} Mesaj trimis prin NeuralMed în numele cabinetului.`,
  ].join("\n");

  const e = escapeHtml;
  const phoneHtml = phone
    ? `<a href="tel:${e(phone.replace(/[^\d+]/g, ""))}" style="color:${C.primary};text-decoration:underline;white-space:nowrap;">${e(phone)}</a>`
    : null;
  const formsBlock = forms
    ? calloutRow({
        label: "Formulare de completat",
        body: `${e(formsIntro!)}</p>
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:16px 0 0 0;">${forms.forms
                    .map(
                      (f, i) => `
                    <tr>
                      <td valign="top" style="${MONO}width:36px;padding:0 0 10px 0;font-size:12px;font-weight:500;letter-spacing:.04em;color:${C.primary};">${String(i + 1).padStart(2, "0")}</td>
                      <td style="${BODY}padding:0 0 10px 0;"><strong style="font-weight:500;color:${C.foreground};">${e(f.title)}</strong>${f.about ? `<br><span style="color:${C.muted};">${e(f.about)}</span>` : ""}</td>
                    </tr>`,
                    )
                    .join("")}
                  </table>
                  <p style="${BODY}margin:6px 0 0 0;"><a href="${e(forms.link)}" target="_blank" style="color:${C.primary};text-decoration:underline;font-weight:500;">Completați formularele&nbsp;&rarr;</a><br><span style="color:${C.muted};">${forms.via === "portal" ? "În portalul pacientului: intrați cu un cod pe email, fără parolă." : `Link personal, valabil până pe ${e(until!)}.`}</span>${
                    inOfficeLine ? `<br><br>${e(inOfficeLine)}` : ""
                  }`,
      })
    : "";
  const rows = `${introRow({ eyebrow: "Memento programare", title: name ? `Bună ziua, ${e(name)}` : "Bună ziua", intro: e(intro) })}${detailsRow({
    heading: "Programarea",
    rows: details.map(([label, value]) => [label, e(value)]),
    top: 0,
  })}${pageUrl ? actionRow({ href: e(pageUrl), label: ACTION, top: 24 }) : ""}${formsBlock}${noteRow(changeLine(phoneHtml, "butonul"))}
        <tr>
          <td style="${PAD}padding-top:32px;padding-bottom:32px;">
            <p style="${BODY}margin:0;">Cu stimă,<br><span style="${SANS}font-weight:600;color:${C.foreground};">${e(practice)}</span></p>
          </td>
        </tr>`;

  const html = brandedEmail({
    title: `Memento programare · ${e(practice)}`,
    preheader: e(preheader),
    tag: e(practice),
    rows,
    assetBase: input.assetBase,
    footer: [`${whyYou(e(practice), child && e(child))}${personal} Mesaj trimis prin NeuralMed în numele cabinetului.`],
  });

  return { subject, preheader, text, html };
}
