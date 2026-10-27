import {
  actionRow,
  BODY,
  brandedEmail,
  C,
  escapeHtml,
  introRow,
  LABEL,
  MONO,
  noteRow,
  PAD,
  SANS,
} from "@/lib/email/branded";
import { DEMO_MAIL_FOOTER, demoSubject } from "@/lib/demo/mail";

// The e-mail that asks a patient to fill in the forms before a visit
// (docs/plans/formulare-pacient-e2e.md, Pas 2). One e-mail per appointment:
// it lists what is owed, carries ONE button to /f/<key> and, for the visit
// itself, a QR code the cabinet's tablet scans to open the same forms.
// The memento 24 h before (ticket #73) lists what is still missing itself
// (features/schedule/reminder-email.ts): one e-mail, not a second one.
//
// With patient accounts on (#88, PATIENT_ACCOUNTS_ENABLED), the button leads
// to the Programare in the patient portal, where the patient signs in with a
// code by e-mail; the QR stays the /f/ link the tablet scans.
//
// It speaks for the CABINET (the patient knows the cabinet, not us), inside
// the NeuralMed frame. CONTENT RULE (dispatch.ts): nothing clinical — form
// names and the appointment time only, never a reason or a diagnosis.
// Everything a person typed (patient, cabinet names) is escaped.

export type InvitationForm = {
  /** What the patient sees: «Consimțământ contact». */
  title: string;
  /** One line on what it covers, no clinical content. */
  about?: string;
};

export type FormInvitationInput = {
  practiceName: string;
  /** Who the e-mail greets: the patient, or a minor's Aparținător. */
  patientName?: string | null;
  /** A minor (spec #1, D10): the child the forms are for, by first name. */
  forChild?: string | null;
  /** Forms to fill in through the link, consents first. */
  forms: InvitationForm[];
  /** Forms that can only be signed at the cabinet (audio recording consent). */
  inOffice?: InvitationForm[];
  link: string;
  /** Where the button leads (#88): the e-mail's own link, or the patient portal. */
  via?: "link" | "portal";
  appointmentAt?: Date | null;
  expiresAt: Date;
  /** The QR image: "cid:…" when sent, a data: URI in previews. Omitted → no QR block. */
  qrSrc?: string;
  /** The demo deployment: marked in the subject and the footer (plan Pas 7). */
  demo?: boolean;
  assetBase?: string;
};

export type FormInvitationEmail = { subject: string; preheader: string; text: string; html: string };

/** Content-ID of the inline QR attachment. */
export const FORM_QR_CID = "formulare-qr";

const TZ = "Europe/Bucharest";
const fmtWhen = (d: Date) =>
  `${d.toLocaleDateString("ro-RO", { weekday: "long", day: "numeric", month: "long", timeZone: TZ })}, ora ${d.toLocaleTimeString("ro-RO", { hour: "2-digit", minute: "2-digit", timeZone: TZ })}`;
const fmtDay = (d: Date) => d.toLocaleDateString("ro-RO", { day: "numeric", month: "long", timeZone: TZ });
const fmtDate = (d: Date) => d.toLocaleDateString("ro-RO", { day: "numeric", month: "long", year: "numeric", timeZone: TZ });

export function formInvitationEmail(input: FormInvitationInput): FormInvitationEmail {
  const practice = input.practiceName.trim();
  const name = input.patientName?.trim() || null;
  const forms = input.forms;
  const inOffice = input.inOffice ?? [];
  const when = input.appointmentAt ? fmtWhen(input.appointmentAt) : null;
  const until = fmtDate(input.expiresAt);
  const forWhom = input.forChild ? ` pentru ${input.forChild.trim()}` : "";

  const plainSubject = `${practice}: formulare${forWhom} de completat înainte de ${input.appointmentAt ? `programarea din ${fmtDay(input.appointmentAt)}` : "consultație"}`;
  const subject = input.demo ? demoSubject(plainSubject) : plainSubject;
  const portal = input.via === "portal";
  const preheader = portal
    ? "Durează câteva minute. Le completați în portalul pacientului, de pe telefon."
    : "Durează câteva minute. Le puteți completa de pe telefon.";
  const signIn = "Cum intrați: deschideți linkul, scrieți această adresă de email și introduceți codul primit pe email. Nu aveți nevoie de parolă.";
  const intro = `${practice} vă roagă să completați câteva formulare${forWhom} înainte de ${when ? `programarea de ${when}` : "consultație"}. Durează câteva minute și ne ajută să vă primim mai repede.`;
  const inOfficeLine = inOffice.length
    ? `${inOffice.map((f) => f.title).join(", ")} se semnează la cabinet, înainte de consultație.`
    : null;
  const child = input.forChild?.trim() || null;
  // Why this inbox: a minor's forms reach the Aparținător, not the patient.
  const whyYou = (p: string, c: string | null) =>
    c
      ? `Primiți acest e-mail ca aparținător pentru ${c}, care are o programare la ${p}.`
      : `Primiți acest e-mail pentru că aveți o programare la ${p}.`;
  const qrLine = "Dacă nu apucați, arătați codul QR din acest e-mail la recepție: tableta cabinetului îl scanează și deschide formularele.";

  const text = [
    name ? `Bună ziua, ${name},` : "Bună ziua,",
    "",
    intro,
    "",
    ...forms.map((f, i) => `${String(i + 1).padStart(2, "0")}. ${f.title}${f.about ? ` — ${f.about}` : ""}`),
    "",
    ...(portal
      ? ["Completați formularele în portalul pacientului:", input.link, signIn]
      : ["Completați formularele aici:", input.link, `Link personal, valabil până pe ${until}.`]),
    ...(inOfficeLine ? ["", inOfficeLine] : []),
    ...(input.qrSrc ? ["", qrLine] : []),
    "",
    "Cu stimă,",
    practice,
    "",
    portal ? whyYou(practice, child) : `${whyYou(practice, child)} Linkul este personal: nu îl redirecționați.`,
    ...(input.demo ? [DEMO_MAIL_FOOTER] : []),
  ].join("\n");

  return {
    subject,
    preheader,
    text,
    html: renderHtml({ ...input, portal, signIn, practice, name, intro, until, inOfficeLine, qrLine, preheader, whyYou: whyYou(escapeHtml(practice), child && escapeHtml(child)) }),
  };
}

function renderHtml(v: FormInvitationInput & {
  portal: boolean;
  signIn: string;
  practice: string;
  name: string | null;
  intro: string;
  until: string;
  inOfficeLine: string | null;
  qrLine: string;
  preheader: string;
  /** The footer's «why you receive this» line, already escaped. */
  whyYou: string;
}): string {
  const e = escapeHtml;
  const link = e(v.link);

  const items = v.forms
    .map(
      (f, i) => `
                <tr>
                  <td valign="top" style="${MONO}width:36px;padding:0 0 14px 0;font-size:12px;font-weight:500;letter-spacing:.04em;color:${C.primary};">${String(i + 1).padStart(2, "0")}</td>
                  <td style="${BODY}padding:0 0 14px 0;"><strong style="font-weight:500;color:${C.foreground};">${e(f.title)}</strong>${f.about ? `<br><span style="color:${C.muted};">${e(f.about)}</span>` : ""}</td>
                </tr>`,
    )
    .join("");

  const qr = v.qrSrc
    ? `
        <tr>
          <td style="${PAD}padding-top:32px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid ${C.borderMuted};border-collapse:collapse;">
              <tr><td colspan="2" style="${LABEL}padding:10px 16px;background:${C.surface};border-bottom:1px solid ${C.borderMuted};">La cabinet</td></tr>
              <tr>
                <td valign="middle" style="padding:16px;width:152px;"><img src="${e(v.qrSrc)}" width="136" height="136" alt="Cod QR pentru formulare" style="display:block;border:0;"></td>
                <td valign="middle" style="${BODY}padding:16px 16px 16px 0;">${e(v.qrLine)}</td>
              </tr>
            </table>
          </td>
        </tr>`
    : "";

  const rows = `${introRow({
    eyebrow: "Înainte de consultație",
    title: v.name ? `Bună ziua, ${e(v.name)}` : "Bună ziua",
    intro: e(v.intro),
  })}
        <tr>
          <td style="${PAD}padding-bottom:8px;">
            <p style="${LABEL}margin:0 0 16px 0;">De completat</p>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${items}
            </table>
          </td>
        </tr>${
          v.portal
            ? `${actionRow({ href: link, label: "Completează în portal", note: "Portalul pacientului · intrați cu un cod pe email", top: 8 })}${noteRow(e(v.signIn), 24)}`
            : actionRow({ href: link, label: "Completează formularele", note: `Link personal · valabil până pe ${e(v.until)}`, top: 8 })
        }${v.inOfficeLine ? noteRow(e(v.inOfficeLine), 24) : ""}${qr}
        <tr>
          <td style="${PAD}padding-top:32px;padding-bottom:32px;">
            <p style="${BODY}margin:0;">Cu stimă,<br><span style="${SANS}font-weight:600;color:${C.foreground};">${e(v.practice)}</span></p>
          </td>
        </tr>`;

  return brandedEmail({
    title: `Formulare · ${e(v.practice)}`,
    preheader: v.preheader,
    tag: e(v.practice),
    rows,
    assetBase: v.assetBase,
    footer: [
      `Butonul nu funcționează? <a href="${link}" target="_blank" style="color:${C.primary};text-decoration:underline;">${v.portal ? "Deschideți portalul de aici" : "Deschideți formularele de aici"}</a>.`,
      v.portal
        ? `${v.whyYou} Mesaj trimis prin NeuralMed în numele cabinetului.`
        : `${v.whyYou} Linkul este personal: nu îl redirecționați. Mesaj trimis prin NeuralMed în numele cabinetului.`,
      ...(v.demo ? [DEMO_MAIL_FOOTER] : []),
    ],
  });
}
