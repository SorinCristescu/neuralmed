import { actionRow, brandedEmail, C, escapeHtml, introRow, noteRow } from "@/lib/email/branded";
import { practiceSignatureRow } from "@/features/schedule/confirmation-email";

// The Recepție answered a Mesaj (ticket #90): the e-mail only says so and
// leads into the portal. The answer itself stays in the portal: an e-mail is
// no place for it, and a reply to this e-mail reaches no one. It speaks for
// the cabinet; every value a person typed is escaped.

export type MessageReplyEmail = { subject: string; preheader: string; text: string; html: string };

export function messageReplyEmail(input: {
  practiceName: string;
  /** The Pacient the thread is about: named when the e-mail goes to their Aparținător. */
  forChild?: string | null;
  /** Absolute URL of the thread in the portal. */
  threadUrl: string;
  assetBase?: string;
}): MessageReplyEmail {
  const practice = input.practiceName.trim();
  const child = input.forChild?.trim() || null;
  const about = child ? `ul despre ${child}` : "";
  const subject = `${practice}: Recepția v-a răspuns la mesaj`;
  const preheader = "Citiți răspunsul în portalul pacientului. Intrați cu un cod pe email, fără parolă.";
  const intro = `Recepția de la ${practice} v-a răspuns la mesaj${about}. Răspunsul este în portalul pacientului.`;
  const howIn =
    "Cum intrați: apăsați butonul, scrieți această adresă de email și introduceți codul primit pe email. Nu aveți nevoie de parolă.";
  const noReply = "Un răspuns la acest email nu este citit. Pentru a scrie din nou recepției, folosiți portalul.";
  const why = (p: string) =>
    `Primiți acest email pentru că ați scris recepției de la ${p} din portalul pacientului. Mesaj trimis prin NeuralMed în numele cabinetului.`;

  const text = [
    "Recepția v-a răspuns",
    "",
    intro,
    "",
    "Citiți răspunsul:",
    input.threadUrl,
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
    eyebrow: "Mesaj nou",
    title: "Recepția v-a răspuns",
    intro: `Recepția de la ${strong(practice)} v-a răspuns la mesaj${child ? `ul despre ${strong(child)}` : ""}. Răspunsul este în portalul pacientului.`,
  })}${actionRow({ href: e(input.threadUrl), label: "Citiți răspunsul" })}${noteRow(
    `<strong style="font-weight:500;">Cum intrați:</strong> apăsați butonul, scrieți această adresă de email și introduceți codul primit pe email. Nu aveți nevoie de parolă.<br><br>${noReply}`,
  )}${practiceSignatureRow(practice)}`;

  const html = brandedEmail({
    title: `Mesaj nou · ${e(practice)}`,
    preheader: e(preheader),
    tag: e(practice),
    rows,
    footer: [why(e(practice))],
    assetBase: input.assetBase,
  });

  return { subject, preheader, text, html };
}
