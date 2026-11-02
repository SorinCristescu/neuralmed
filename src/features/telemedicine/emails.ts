import {
  actionRow,
  brandedEmail,
  calloutRow,
  detailsRow,
  escapeHtml,
  introRow,
  noteRow,
} from "@/lib/email/branded";
import { day, dayShort, phoneLinkHtml, practiceSignatureRow, time, whyYou } from "@/features/schedule/confirmation-email";
import { teleconsultInfo } from "@/features/telemedicine/info-text";

// The Teleconsultație's two e-mails (docs/plans/telemedicina.md, #252): the
// confirmation, which carries the information HG 1133/2022 requires (Anexa 2,
// art. 3 and 5), and the memento 10 minutes before (Q-B4). They speak for the
// CABINET inside the NeuralMed frame. CONTENT RULE: no Date clinice, only the
// visit type's name, the time and the doctor. Everything a person typed is
// escaped.

const AUTO = "Acest e-mail este trimis automat, iar un răspuns la el nu este citit.";

type Common = {
  practiceName: string;
  /** Who the e-mail greets: the patient, or a minor's Aparținător. */
  patientName?: string | null;
  /** A Persoană în grijă: the person the Teleconsultație is for, by first name. */
  forChild?: string | null;
  startsAt: Date;
  physicianName: string;
  assetBase?: string;
};

export type TeleconsultConfirmationInput = Common & {
  /** «medic primar cardiologie». */
  physicianQualification: string;
  visitTypeName: string;
  /** «250 lei». */
  fee: string;
  /** The cabinet's lines from Organizație › Teleconsultații (Q-A8). */
  contact: string;
  support: string;
  practicePhone?: string | null;
  /** The appointment in the portal. */
  portalUrl: string;
  /** Booked by the cabinet: the patient still has to accept the information in the portal. */
  needsConsent: boolean;
};

export type TeleconsultEmail = { subject: string; preheader: string; text: string; html: string };

export function teleconsultConfirmationEmail(input: TeleconsultConfirmationInput): TeleconsultEmail {
  const practice = input.practiceName.trim();
  const name = input.patientName?.trim() || null;
  const child = input.forChild?.trim() || null;
  const forWhom = child ? ` pentru ${child}` : "";
  const subject = `Teleconsultație confirmată${forWhom}: ${dayShort(input.startsAt)}, ora ${time(input.startsAt)}, cu ${input.physicianName}`;
  const preheader = input.needsConsent
    ? "Înainte de apel, citiți și acceptați informațiile în portal."
    : "Intrați din portal cu 10 minute înainte. Informațiile despre teleconsultație sunt mai jos.";
  const intro =
    `Teleconsultația ${child ? `pentru ${child}` : "dumneavoastră"} cu ${input.physicianName}, de la ${practice}, ` +
    "este confirmată. Se ține prin video, din portal, de pe telefon sau calculator.";
  const details: [string, string][] = [
    ["Ziua", day(input.startsAt)],
    ["Ora", time(input.startsAt)],
    ["Medic", input.physicianName],
    ["Tipul", input.visitTypeName],
    ["Tariful", input.fee],
  ];
  const info = teleconsultInfo({
    cabinetName: practice,
    contact: input.contact,
    support: input.support,
    doctor: { name: input.physicianName, qualification: input.physicianQualification },
    fee: input.fee,
  });
  const ACTION = input.needsConsent ? "Citiți și acceptați în portal" : "Deschideți în portal";
  const CONSENT =
    "Cabinetul v-a programat la o teleconsultație. Înainte de apel, citiți informațiile și dați-vă acordul în portal; " +
    "fără acord, nu puteți intra în apel.";
  const change = (phone: string | null) =>
    phone
      ? `Nu mai puteți? Mutați sau anulați teleconsultația din portal. Pentru o întrebare, sunați la cabinet, la ${phone}. ${AUTO}`
      : `Nu mai puteți? Mutați sau anulați teleconsultația din portal. ${AUTO}`;

  const text = [
    name ? `Bună ziua, ${name},` : "Bună ziua,",
    "",
    intro,
    "",
    ...details.map(([l, v]) => `${l}: ${v}`),
    "",
    ...(input.needsConsent ? [CONSENT, ""] : []),
    `${ACTION}: ${input.portalUrl}`,
    "",
    "Înainte de teleconsultație",
    ...info.flatMap((s) => [`${s.title}: ${s.body}`]),
    "",
    change(input.practicePhone?.trim() || null),
    "",
    "Cu stimă,",
    practice,
    "",
    `${whyYou(practice, child)} Mesaj trimis prin NeuralMed în numele cabinetului.`,
  ].join("\n");

  const e = escapeHtml;
  const rows = [
    introRow({
      eyebrow: "Teleconsultație confirmată",
      title: name ? `Bună ziua, ${e(name)}` : "Bună ziua",
      intro: e(intro),
    }),
    detailsRow({ heading: "Teleconsultația", rows: details.map(([l, v]) => [l, e(v)]), top: 0 }),
    input.needsConsent ? calloutRow({ label: "Acordul dumneavoastră", body: e(CONSENT), tone: "warning" }) : "",
    actionRow({ href: e(input.portalUrl), label: ACTION, top: 24 }),
    detailsRow({ heading: "Înainte de teleconsultație", rows: info.map((s) => [e(s.title), e(s.body)]), top: 32 }),
    noteRow(change(phoneLinkHtml(input.practicePhone?.trim() || null))),
    practiceSignatureRow(practice),
  ].join("");

  const html = brandedEmail({
    title: `Teleconsultație confirmată · ${e(practice)}`,
    preheader: e(preheader),
    tag: e(practice),
    rows,
    assetBase: input.assetBase,
    footer: [`${whyYou(e(practice), child && e(child))} Mesaj trimis prin NeuralMed în numele cabinetului.`],
  });
  return { subject, preheader, text, html };
}

export type TeleconsultReminderInput = Common & {
  /** Where the patient enters: the call page in the portal. */
  joinUrl: string;
};

/** Ten minutes before (Q-B4): the way in, and what happens next. */
export function teleconsultReminderEmail(input: TeleconsultReminderInput): TeleconsultEmail {
  const practice = input.practiceName.trim();
  const name = input.patientName?.trim() || null;
  const child = input.forChild?.trim() || null;
  const subject = `Teleconsultația începe la ${time(input.startsAt)}, cu ${input.physicianName}`;
  const preheader = "Intrați din portal: verificați camera, apoi așteptați în sala de așteptare.";
  const intro =
    `Teleconsultația ${child ? `pentru ${child}` : "dumneavoastră"} cu ${input.physicianName} începe în 10 minute, ` +
    `la ora ${time(input.startsAt)}. Puteți intra de acum.`;
  const steps =
    "Apăsați butonul, verificați camera și microfonul, apoi așteptați în sala de așteptare până vă primește medicul. " +
    "Țineți actul de identitate la îndemână.";
  const ACTION = "Intră în teleconsultație";

  const text = [
    name ? `Bună ziua, ${name},` : "Bună ziua,",
    "",
    intro,
    "",
    `${ACTION}: ${input.joinUrl}`,
    "",
    steps,
    "",
    AUTO,
    "",
    "Cu stimă,",
    practice,
    "",
    `${whyYou(practice, child)} Mesaj trimis prin NeuralMed în numele cabinetului.`,
  ].join("\n");

  const e = escapeHtml;
  const rows = [
    introRow({ eyebrow: "Începe în 10 minute", title: name ? `Bună ziua, ${e(name)}` : "Bună ziua", intro: e(intro) }),
    actionRow({ href: e(input.joinUrl), label: ACTION, top: 0 }),
    calloutRow({ label: "Ce urmează", body: e(steps) }),
    noteRow(AUTO),
    practiceSignatureRow(practice),
  ].join("");

  const html = brandedEmail({
    title: `Teleconsultația începe · ${e(practice)}`,
    preheader: e(preheader),
    tag: e(practice),
    rows,
    assetBase: input.assetBase,
    footer: [`${whyYou(e(practice), child && e(child))} Mesaj trimis prin NeuralMed în numele cabinetului.`],
  });
  return { subject, preheader, text, html };
}

export type TeleconsultNotHeldInput = Common & {
  outcome: "technical" | "doctor_absent" | "patient_absent";
  /** The cabinet's contact line (Q-A8). */
  contact: string;
  /** Where the patient books again: Programare nouă in the portal. */
  bookUrl: string;
};

/**
 * A Teleconsultație that did not happen (#256, the design's «stările roșii»):
 * not held for technical reasons, the doctor never came in, or the patient
 * did not come. Says what happened and the way to a new hour. (Faza B adds
 * the refund line.)
 */
export function teleconsultNotHeldEmail(input: TeleconsultNotHeldInput): TeleconsultEmail {
  const practice = input.practiceName.trim();
  const name = input.patientName?.trim() || null;
  const child = input.forChild?.trim() || null;
  const when = `${dayShort(input.startsAt)}, ora ${time(input.startsAt)}`;
  const whose = child ? `pentru ${child}` : "dumneavoastră";
  const copy = {
    technical: {
      subject: `Teleconsultația de ${dayShort(input.startsAt)} nu s-a putut ține`,
      eyebrow: "Teleconsultație neefectuată",
      intro: `Teleconsultația ${whose} cu ${input.physicianName}, de ${when}, nu s-a putut ține din motive tehnice. Ne pare rău.`,
      next: "Cabinetul vă contactează pentru o nouă oră. O puteți alege și singur din portal.",
    },
    doctor_absent: {
      subject: `Teleconsultația de ${dayShort(input.startsAt)} nu a avut loc`,
      eyebrow: "Teleconsultație neefectuată",
      intro: `Teleconsultația ${whose} cu ${input.physicianName}, de ${when}, nu a avut loc: medicul nu a putut intra în apel. Ne cerem scuze.`,
      next: "Cabinetul vă contactează pentru o nouă oră. O puteți alege și singur din portal.",
    },
    patient_absent: {
      subject: `Teleconsultația de ${dayShort(input.startsAt)} a fost ratată`,
      eyebrow: "Teleconsultație ratată",
      intro: `Medicul v-a așteptat la teleconsultația ${whose} de ${when}, dar nimeni nu a intrat în apel. Programarea a fost marcată ca ratată.`,
      next: "Dacă doriți o nouă teleconsultație, o puteți programa din portal.",
    },
  }[input.outcome];
  const preheader = copy.next;
  const ACTION = "Programați din nou";
  const help = `Întrebări: ${input.contact}.`;

  const text = [
    name ? `Bună ziua, ${name},` : "Bună ziua,",
    "",
    copy.intro,
    "",
    copy.next,
    `${ACTION}: ${input.bookUrl}`,
    "",
    help,
    "",
    AUTO,
    "",
    "Cu stimă,",
    practice,
    "",
    `${whyYou(practice, child)} Mesaj trimis prin NeuralMed în numele cabinetului.`,
  ].join("\n");

  const e = escapeHtml;
  const rows = [
    introRow({ eyebrow: copy.eyebrow, title: name ? `Bună ziua, ${e(name)}` : "Bună ziua", intro: e(copy.intro) }),
    calloutRow({ label: "Ce urmează", body: e(copy.next) }),
    actionRow({ href: e(input.bookUrl), label: ACTION, top: 16 }),
    noteRow(`${e(help)} ${AUTO}`),
    practiceSignatureRow(practice),
  ].join("");

  const html = brandedEmail({
    title: `${copy.eyebrow} · ${e(practice)}`,
    preheader: e(preheader),
    tag: e(practice),
    rows,
    assetBase: input.assetBase,
    footer: [`${whyYou(e(practice), child && e(child))} Mesaj trimis prin NeuralMed în numele cabinetului.`],
  });
  return { subject: copy.subject, preheader, text, html };
}
