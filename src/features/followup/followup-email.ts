import { actionRow, brandedEmail, C, escapeHtml, introRow, noteRow } from "@/lib/email/branded";
import { practiceSignatureRow } from "@/features/schedule/confirmation-email";

// The follow-up a Medic scheduled after a visit (ticket #93): a few questions
// about how the patient feels, answered in the portal. The e-mail asks them to
// answer and leads there; no Date clinice (not the questions, not the visit's
// reason). It says the answers reach the Medic, and that for an emergency the
// patient calls 112, because the portal is not watched around the clock. It
// speaks for the cabinet; every value a person typed is escaped.

export type FollowupEmail = { subject: string; preheader: string; text: string; html: string };

export function followupInviteEmail(input: {
  practiceName: string;
  physicianName: string;
  /** The Pacient it is about, by first name, when the e-mail goes to their Aparținător. */
  forChild?: string | null;
  /** Absolute URL of the questionnaire in the portal. */
  followupUrl: string;
  assetBase?: string;
}): FollowupEmail {
  const practice = input.practiceName.trim();
  const physician = input.physicianName.trim();
  const child = input.forChild?.trim() || null;
  const how = child ? `Cum se simte ${child} după consultație?` : "Cum vă simțiți după consultație?";
  const subject = `${practice}: ${how}`;
  const preheader = "Câteva întrebări scurte în portal. Răspunsurile ajung la medic.";
  const intro = `${physician} vă roagă să răspundeți la câteva întrebări scurte despre ${child ? `cum se simte ${child}` : "cum vă simțiți"} după consultație. Durează un minut, în portalul pacientului, iar răspunsurile ajung la medic.`;
  const urgent = "Pentru o urgență nu așteptați răspunsul: sunați la 112.";
  const howIn =
    "Cum intrați: apăsați butonul, scrieți această adresă de email și introduceți codul primit pe email. Nu aveți nevoie de parolă.";
  const noReply = "Un răspuns la acest email nu este citit.";
  const why = (p: string) =>
    `Primiți acest email pentru că medicul dumneavoastră de la ${p} a programat o întrebare de urmărire după consultație. Mesaj trimis prin NeuralMed în numele cabinetului.`;

  const text = [
    how,
    "",
    intro,
    "",
    "Răspundeți în portal:",
    input.followupUrl,
    "",
    urgent,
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
    eyebrow: "Follow-up",
    title: e(how),
    intro: `${strong(physician)} vă roagă să răspundeți la câteva întrebări scurte despre ${child ? `cum se simte ${strong(child)}` : "cum vă simțiți"} după consultație. Durează un minut, în portalul pacientului, iar răspunsurile ajung la medic.`,
  })}${actionRow({ href: e(input.followupUrl), label: "Răspundeți" })}${noteRow(
    `<strong style="font-weight:500;">${urgent}</strong><br><br><strong style="font-weight:500;">Cum intrați:</strong> apăsați butonul, scrieți această adresă de email și introduceți codul primit pe email. Nu aveți nevoie de parolă.<br><br>${noReply}`,
  )}${practiceSignatureRow(practice)}`;

  const html = brandedEmail({
    title: `Follow-up · ${e(practice)}`,
    preheader: e(preheader),
    tag: e(practice),
    rows,
    footer: [why(e(practice))],
    assetBase: input.assetBase,
  });

  return { subject, preheader, text, html };
}
