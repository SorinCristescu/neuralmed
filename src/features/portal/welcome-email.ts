import {
  BODY,
  brandedEmail,
  C,
  escapeHtml,
  introRow,
  actionRow,
  MONO,
  noteRow,
  PAD,
  teamSignOffRow,
} from "@/lib/email/branded";

// The welcome a new Cont de pacient receives (ticket #83), once per account:
// a cabinet registered a Pacient on this email, so the address now has an
// account in the patient portal. It says what the portal holds today and how
// to sign in (a code by email, no password). Nothing it promises is missing.

export type WelcomeEmail = { subject: string; text: string; html: string };

const WHAT = [
  ["Programările", "Le vedeți pe toate, pentru dumneavoastră și pentru persoanele din grija dumneavoastră, de la toate cabinetele NeuralMed."],
  ["Fișa", "Rezumatul fiecărei vizite, rețetele de descărcat și consimțămintele."],
  ["Declarațiile", "Îi spuneți medicului despre alergii, medicație și suplimente, înainte de consultație."],
] as const;

export function portalWelcomeEmail(input: {
  /** The cabinet that registered the Pacient. */
  practiceName: string;
  /** The Pacient the cabinet registered on this email (the holder, or a child). */
  patientName: string;
  email: string;
  /** Absolute URL of the portal. */
  portalUrl: string;
  /** Absolute base of the public site, for the brand images. */
  assetBase?: string;
}): WelcomeEmail {
  const practice = input.practiceName.trim();
  const patient = input.patientName.trim();
  const email = input.email.trim();
  const subject = `${practice}: contul dumneavoastră în portalul pacientului`;

  const text = [
    "Bun venit în portalul pacientului",
    "",
    `${practice} v-a creat un cont în portalul pacientului NeuralMed, pentru ${patient}. Contul este legat de această adresă de email.`,
    "",
    "În portal găsiți:",
    ...WHAT.map(([title, body], i) => `0${i + 1} ${title}: ${body}`),
    "",
    "Intrați în portal:",
    input.portalUrl,
    "",
    "Cum intrați: deschideți linkul, scrieți această adresă de email și introduceți codul primit pe email. Nu aveți nevoie de parolă.",
    "",
    "Echipa NeuralMed",
    "",
    `Primiți acest email pentru că ${practice} a înregistrat adresa ${email} în fișa unui pacient.`,
    "Dacă emailul a ajuns la dumneavoastră din greșeală, ignorați-l și anunțați cabinetul să corecteze adresa.",
  ].join("\n");

  return { subject, text, html: renderHtml({ practice, patient, email, portalUrl: input.portalUrl, assetBase: input.assetBase }) };
}

function renderHtml(v: { practice: string; patient: string; email: string; portalUrl: string; assetBase?: string }): string {
  const e = escapeHtml;
  const what = WHAT.map(
    ([title, body], i) => `
                <tr>
                  <td valign="top" style="${MONO}width:36px;padding:0 0 14px 0;font-size:12px;font-weight:500;letter-spacing:.04em;color:${C.primary};">0${i + 1}</td>
                  <td style="${BODY}padding:0 0 14px 0;"><strong style="font-weight:500;color:${C.foreground};">${title}</strong><br><span style="color:${C.muted};">${body}</span></td>
                </tr>`,
  ).join("");

  const rows = `${introRow({
    eyebrow: "Cont nou",
    title: "Bun venit în portalul pacientului",
    intro: `<strong style="font-weight:500;color:${C.foreground};">${e(v.practice)}</strong> v-a creat un cont în portalul
              pacientului NeuralMed, pentru <strong style="font-weight:500;color:${C.foreground};">${e(v.patient)}</strong>.
              Contul este legat de această adresă de email.`,
  })}
        <tr>
          <td style="${PAD}padding-bottom:16px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${what}
            </table>
          </td>
        </tr>${actionRow({ href: e(v.portalUrl), label: "Intrați în portal" })}${noteRow(
    "<strong style=\"font-weight:500;\">Cum intrați:</strong> apăsați butonul, scrieți această adresă de email și introduceți codul primit pe email. Nu aveți nevoie de parolă.",
  )}${teamSignOffRow()}`;

  return brandedEmail({
    title: "Bun venit în portalul pacientului",
    preheader: "Programările și fișa, într-un singur loc. Intrați cu un cod pe email, fără parolă.",
    tag: "Portal pacient",
    rows,
    footer: [
      `Primiți acest email pentru că ${e(v.practice)} a înregistrat adresa ${e(v.email)} în fișa unui pacient.`,
      "Dacă emailul a ajuns la dumneavoastră din greșeală, ignorați-l și anunțați cabinetul să corecteze adresa.",
    ],
    assetBase: v.assetBase,
  });
}
