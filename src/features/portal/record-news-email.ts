import { actionRow, brandedEmail, C, escapeHtml, introRow, noteRow } from "@/lib/email/branded";
import { practiceSignatureRow } from "@/features/schedule/confirmation-email";

// Something new in the Fișa (ticket #91): a document the cabinet issued
// (scrisoare, trimitere, adeverință), lab results a Medic confirmed, or a
// Notă de la medic (#92). The
// e-mail says only that and leads into the portal: no Date clinice, not even
// the document's title or the test's name. It cannot be turned off (spec #66):
// documents and Programări always reach the patient. It speaks for the
// cabinet; every value a person typed is escaped.

export type RecordNewsKind = "document" | "lab" | "note";
export type RecordNewsEmail = { subject: string; preheader: string; text: string; html: string };

const COPY: Record<
  RecordNewsKind,
  { eyebrow: string; title: string; subject: (p: string) => string; what: string; find: string; action: string }
> = {
  document: {
    eyebrow: "Document nou",
    title: "Aveți un document nou",
    subject: (p) => `${p}: un document nou în portal`,
    what: "un document nou",
    find: "Îl găsiți",
    action: "Deschideți fișa",
  },
  lab: {
    eyebrow: "Analize",
    title: "Aveți rezultate noi de analize",
    subject: (p) => `${p}: rezultate noi de analize în portal`,
    what: "rezultate noi de analize, confirmate de medic",
    find: "Le găsiți",
    action: "Vedeți rezultatele",
  },
  // A Notă de la medic (#92): it may hold Date clinice, so not a word of it here.
  note: {
    eyebrow: "Notă de la medic",
    title: "Aveți o notă de la medic",
    subject: (p) => `${p}: o notă nouă de la medic`,
    what: "o notă de la medic",
    find: "O găsiți",
    action: "Citiți nota",
  },
};

export function recordNewsEmail(input: {
  kind: RecordNewsKind;
  practiceName: string;
  /** The Pacient it is for, by first name, when the e-mail goes to their Aparținător. */
  forChild?: string | null;
  /** Absolute URL of the person's Fișa in the portal. */
  recordUrl: string;
  assetBase?: string;
}): RecordNewsEmail {
  const c = COPY[input.kind];
  const practice = input.practiceName.trim();
  const child = input.forChild?.trim() || null;
  const subject = c.subject(practice);
  const preheader = `${c.find} în fișa din portalul pacientului. Intrați cu un cod pe email, fără parolă.`;
  const forWhom = (s: string) => (child ? `pentru ${s}` : "pentru dumneavoastră");
  const intro = `${practice} a pus în portal ${c.what}, ${forWhom(child ?? "")}. ${c.find} în fișa din portalul pacientului.`;
  const howIn =
    "Cum intrați: apăsați butonul, scrieți această adresă de email și introduceți codul primit pe email. Nu aveți nevoie de parolă.";
  const noReply = "Un răspuns la acest email nu este citit. Pentru întrebări, scrieți recepției din portal, la Mesaje.";
  const why = (p: string) =>
    `Primiți acest email pentru că sunteți pacient la ${p}. Emailurile despre documente noi nu se pot opri. Mesaj trimis prin NeuralMed în numele cabinetului.`;

  const text = [
    c.title,
    "",
    intro,
    "",
    `${c.action}:`,
    input.recordUrl,
    "",
    howIn,
    noReply,
    "",
    "Cu stimă,",
    practice,
    "",
    why(practice),
  ].join("\n");

  const e = escapeHtml;
  const strong = (s: string) => `<strong style="font-weight:500;color:${C.foreground};">${e(s)}</strong>`;
  const rows = `${introRow({
    eyebrow: c.eyebrow,
    title: c.title,
    intro: `${strong(practice)} a pus în portal ${c.what}, ${child ? `pentru ${strong(child)}` : "pentru dumneavoastră"}. ${c.find} în fișa din portalul pacientului.`,
  })}${actionRow({ href: e(input.recordUrl), label: c.action })}${noteRow(
    `<strong style="font-weight:500;">Cum intrați:</strong> apăsați butonul, scrieți această adresă de email și introduceți codul primit pe email. Nu aveți nevoie de parolă.<br><br>${noReply}`,
  )}${practiceSignatureRow(practice)}`;

  const html = brandedEmail({
    title: `${c.eyebrow} · ${e(practice)}`,
    preheader: e(preheader),
    tag: e(practice),
    rows,
    footer: [why(e(practice))],
    assetBase: input.assetBase,
  });

  return { subject, preheader, text, html };
}
