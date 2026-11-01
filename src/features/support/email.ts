import {
  SUPPORT_CATEGORY_LABEL,
  formatTicketNumber,
  type SupportCategory,
} from "@/features/support/support";
import {
  BODY,
  C,
  PAD,
  LABEL,
  actionRow,
  brandedEmail,
  escapeHtml,
  introRow,
  noteRow,
  teamSignOffRow,
} from "@/lib/email/branded";

// Suport e-mails (#227, docs/plans/suport-cabinete.md §7), on the branded
// frame (src/lib/email/branded.ts):
//   - the team's reply to the sender, WITH its text and the sesizare's number
//     (the user's rule of 2026-11-01). The reply is written by the NeuralMed
//     team, so it carries no patient data; the cabinet's own description is
//     never quoted.
//   - an alert to the team when a sesizare arrives or a cabinet writes again.

export type SupportEmail = { subject: string; text: string; html: string };

const e = escapeHtml;

/** The team's reply as a quoted block, line breaks kept. */
function replyRow(reply: string): string {
  const body = e(reply).replace(/\r?\n/g, "<br>");
  return `
        <tr>
          <td style="${PAD}padding-top:0;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.primarySoft};border-left:2px solid ${C.primary};">
              <tr>
                <td style="padding:16px 20px;">
                  <p style="${LABEL}margin:0 0 8px 0;">Răspunsul echipei</p>
                  <p style="${BODY}margin:0;color:${C.foreground};">${body}</p>
                </td>
              </tr>
            </table>
          </td>
        </tr>`;
}

export function supportReplyEmail(input: {
  number: number;
  senderName: string;
  reply: string;
  /** The sesizare in Suport, on the app the sender uses (main or demo). */
  link: string;
  assetBase?: string;
}): SupportEmail {
  const number = formatTicketNumber(input.number);
  const name = input.senderName.trim();
  const reply = input.reply.trim();
  const subject = `Răspuns la sesizarea ${number}`;
  const preview = reply.replace(/\s+/g, " ").slice(0, 110);

  const text = [
    `Bună ziua, ${name},`,
    "",
    `Echipa NeuralMed a răspuns la sesizarea ${number}:`,
    "",
    reply,
    "",
    "Deschideți sesizarea:",
    input.link,
    "",
    `Pentru a continua conversația, răspundeți din aplicație, în Suport: totul rămâne la un loc, sub numărul ${number}.`,
    "",
    "Echipa NeuralMed",
  ].join("\n");

  const html = brandedEmail({
    title: subject,
    preheader: e(preview),
    tag: "Suport",
    rows: [
      introRow({
        eyebrow: `Sesizarea ${number}`,
        title: "Echipa NeuralMed v-a răspuns",
        intro: `Bună ziua, ${e(name)},<br>ați primit un răspuns la sesizarea ${number}.`,
      }),
      replyRow(reply),
      actionRow({ href: e(input.link), label: "Deschide sesizarea", top: 24 }),
      noteRow(`Pentru a continua conversația, răspundeți din aplicație, în Suport: totul rămâne la un loc, sub numărul ${number}.`),
      teamSignOffRow(),
    ].join(""),
    footer: [`Primiți acest e-mail pentru că ați trimis sesizarea ${number} din aplicația NeuralMed.`],
    assetBase: input.assetBase,
  });

  return { subject, text, html };
}

export function supportAlertEmail(input: {
  number: number;
  kind: "new" | "message";
  category: SupportCategory;
  /** The cabinet's name, or who the demo visitor is. */
  origin: string;
  demo: boolean;
  /** The sesizare in Platformă › Suport. */
  link: string;
  assetBase?: string;
}): SupportEmail {
  const number = formatTicketNumber(input.number);
  const type = SUPPORT_CATEGORY_LABEL[input.category];
  const origin = `${input.demo ? "Demo · " : ""}${input.origin.trim()}`;
  const what = input.kind === "new" ? `Sesizare nouă ${number}` : `Mesaj nou la sesizarea ${number}`;
  const subject = `${what} · ${type} · ${origin}`;
  const intro =
    input.kind === "new"
      ? `${e(origin)} a trimis o sesizare: ${e(type.toLowerCase())}.`
      : `${e(origin)} a scris din nou la sesizarea ${number}.`;

  const text = [what, `${type} · ${origin}`, "", "Deschideți în Platformă › Suport:", input.link].join("\n");

  const html = brandedEmail({
    title: e(subject),
    preheader: e(`${type} · ${origin}`),
    tag: "Suport",
    rows: [
      introRow({ eyebrow: `Sesizarea ${number}`, title: e(what), intro }),
      actionRow({ href: e(input.link), label: "Deschide în Platformă" }),
      teamSignOffRow(),
    ].join(""),
    footer: ["Primiți acest e-mail pentru că adresa este setată ca SUPPORT_ALERT_EMAIL în NeuralMed."],
    assetBase: input.assetBase,
  });

  return { subject, text, html };
}
