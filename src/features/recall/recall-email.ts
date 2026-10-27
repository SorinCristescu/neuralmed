import { actionRow, brandedEmail, C, escapeHtml, introRow, noteRow } from "@/lib/email/branded";
import { phoneLinkHtml, practiceSignatureRow } from "@/features/schedule/confirmation-email";

// «E timpul pentru control» (ticket #94): a Pacient who has not been back for
// the cabinet's recall window is invited to book a check-up. Sent only with an
// active contact consent, and it can always be stopped: the link at the
// bottom unsubscribes from this cabinet's recall (and the one-click header
// does the same from the mail client). No Date clinice: not the reason of the
// last visit, not its date. It speaks for the cabinet; every value a person
// typed is escaped.

export type RecallEmail = { subject: string; preheader: string; text: string; html: string };

export function recallEmail(input: {
  practiceName: string;
  /** The recall window, in months (the cabinet's setting). */
  months: number;
  /** The Pacient it is about, by first name, when the e-mail goes to their Aparținător. */
  forChild?: string | null;
  /** The cabinet's phone; null when it has none. */
  practicePhone?: string | null;
  /** Absolute URL of «Programare nouă» in the portal; null when the portal is off. */
  bookUrl?: string | null;
  /** Absolute URL of the unsubscribe page. */
  unsubscribeUrl: string;
  assetBase?: string;
}): RecallEmail {
  const practice = input.practiceName.trim();
  const child = input.forChild?.trim() || null;
  const phone = input.practicePhone?.trim() || null;
  const since = input.months === 1 ? "o lună" : `${input.months} luni`;
  const whose = child ? `lui ${child}` : "dumneavoastră";
  const subject = `${practice}: e timpul pentru control`;
  const preheader = `Au trecut peste ${since} de la ultima vizită. Programați un control.`;
  const intro = `Au trecut peste ${since} de la ultima vizită ${whose} la ${practice}. Vă recomandăm un control, ca să vedem împreună că totul este în regulă.`;
  const book = input.bookUrl
    ? phone
      ? `Vă puteți programa din portalul pacientului sau sunând la cabinet, la ${phone}.`
      : "Vă puteți programa din portalul pacientului."
    : phone
      ? `Sunați la cabinet, la ${phone}, ca să vă programați.`
      : "Contactați cabinetul ca să vă programați.";
  const stop = "Nu mai doriți aceste emailuri? Dezabonați-vă";
  const why = (p: string) =>
    `Primiți acest email pentru că ați fost de acord ca ${p} să vă contacteze pentru controale. Mesaj trimis prin NeuralMed în numele cabinetului.`;

  const text = [
    "E timpul pentru control",
    "",
    intro,
    "",
    ...(input.bookUrl ? ["Faceți o programare:", input.bookUrl, ""] : []),
    book,
    "Un răspuns la acest email nu este citit.",
    "",
    "Cu stimă,",
    practice,
    "",
    why(practice),
    `${stop}: ${input.unsubscribeUrl}`,
  ].join("\n");

  const e = escapeHtml;
  const phoneHtml = phoneLinkHtml(phone);
  const bookHtml = input.bookUrl
    ? phoneHtml
      ? `Vă puteți programa din portalul pacientului sau sunând la cabinet, la ${phoneHtml}.`
      : "Vă puteți programa din portalul pacientului."
    : phoneHtml
      ? `Sunați la cabinet, la ${phoneHtml}, ca să vă programați.`
      : "Contactați cabinetul ca să vă programați.";
  const strong = (s: string) => `<strong style="font-weight:500;color:${C.foreground};">${e(s)}</strong>`;
  const rows = `${introRow({
    eyebrow: "Control",
    title: "E timpul pentru control",
    intro: `Au trecut peste ${since} de la ultima vizită ${child ? `lui ${strong(child)}` : "dumneavoastră"} la ${strong(practice)}. Vă recomandăm un control, ca să vedem împreună că totul este în regulă.`,
  })}${input.bookUrl ? actionRow({ href: e(input.bookUrl), label: "Faceți o programare" }) : ""}${noteRow(
    `${bookHtml}<br><br>Un răspuns la acest email nu este citit.`,
  )}${practiceSignatureRow(practice)}`;

  const html = brandedEmail({
    title: `E timpul pentru control · ${e(practice)}`,
    preheader: e(preheader),
    tag: e(practice),
    rows,
    footer: [
      why(e(practice)),
      `${stop} de la <a href="${e(input.unsubscribeUrl)}" style="color:${C.primary};text-decoration:underline;">rechemările ${e(practice)}</a>.`,
    ],
    assetBase: input.assetBase,
  });

  return { subject, preheader, text, html };
}
