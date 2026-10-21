import type { DemoType } from "@/features/platform/demoSchema";
import {
  BODY,
  brandedEmail,
  C,
  escapeHtml,
  EYEBROW,
  introRow,
  LABEL,
  MONO,
  PAD,
  signatureRow,
} from "@/lib/email/branded";

// The e-mail that carries a prospect's demo access link: a branded HTML
// message (logo, wordmark, a "Intră în cabinetul demo" button, a details
// frame) with a plain-text twin, which is also the mailto: draft when Resend
// is not configured. Personalised with the contact's name and, when they
// wrote one, their own message as the reason for the request. No PHI: the
// prospect's own name, practice and words only.
//
// It follows DESIGN.md like the app: flat (radius 0), borders over shadows,
// the BrandLock (indigo square mark + black wordmark), Inter titles, Geist
// Mono text with uppercase +0.04em labels and buttons, indigo only for the
// action. E-mail rules: tables and inline styles only (Outlook ignores most
// CSS), PNG brand images on an absolute URL (no SVG in Gmail;
// public/assets/email/), web fonts with system fallbacks (Gmail strips
// them), every value the prospect typed is escaped.

export type DemoAccessEmail = { to?: string; subject: string; text: string; html?: string };

const MEETING_LINE: Record<DemoType, string | null> = {
  link: null,
  online:
    "Pentru demonstrația online (o oră, pe video-call) vă confirmăm separat ziua și ora; linkul pentru call vine odată cu confirmarea.",
  onsite: "Pentru demonstrația la cabinet vă confirmăm separat ziua vizitei.",
};

const TYPE_LABEL: Record<DemoType, string> = {
  link: "Acces la cabinetul demo",
  online: "Acces demo + demonstrație online",
  onsite: "Acces demo + vizită la cabinet",
};

const TRY_THIS = [
  ["Programări și recepție", "calendarul zilei, confirmări și pacienții care sosesc"],
  ["Fișa pacientului", "istoric, tratamente, analize și documente, într-un singur loc"],
  ["Scribul AI", "nota de consultație redactată din conversație, gata de semnat"],
] as const;

const fmtDay = (d: Date) =>
  d.toLocaleDateString("ro-RO", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Bucharest" });

/** The prospect's message as a short reason: trimmed, one paragraph, at most ~280 characters. */
function reasonFrom(message: string | null | undefined): string | null {
  const flat = (message ?? "").replace(/\s+/g, " ").trim();
  if (!flat) return null;
  return flat.length > 280 ? `${flat.slice(0, 277).trimEnd()}…` : flat;
}

export function demoAccessEmail(input: {
  contactName: string;
  practiceName: string;
  demoType: DemoType;
  link: string;
  expiresAt: Date;
  /** What the prospect wrote on the form, if anything. */
  message?: string | null;
  /** Absolute base of the public site, for the logo images. */
  assetBase?: string;
}): DemoAccessEmail {
  const name = input.contactName.trim();
  const practice = input.practiceName.trim();
  const until = fmtDay(input.expiresAt);
  const meeting = MEETING_LINE[input.demoType];
  const reason = reasonFrom(input.message);
  const subject = `${name}, cabinetul demo NeuralMed vă așteaptă`;

  const text = [
    `Bună ziua, ${name},`,
    "",
    `Vă mulțumim pentru interesul față de NeuralMed. Cabinetul demo pentru ${practice} este pregătit: un cabinet complet, cu pacienți și programări fictive, în care puteți încerca aplicația în ritmul dumneavoastră.`,
    ...(reason ? ["", `Ne-ați scris: „${reason}”`, "În cabinetul demo puteți vedea exact asta, pe date fictive, fără niciun risc."] : []),
    "",
    "Intrați în cabinetul demo:",
    input.link,
    "",
    `Linkul este personal și valabil până pe ${until}. Îl puteți deschide de câte ori doriți, de pe orice dispozitiv, fără parolă. Datele din cabinetul demo sunt fictive și se resetează în fiecare noapte.`,
    ...(meeting ? ["", meeting] : []),
    "",
    "Dacă aveți întrebări, răspundeți la acest e-mail sau scrieți-ne la office@neuralmed.io.",
    "",
    "Cu drag,",
    "Echipa NeuralMed",
  ].join("\n");

  return { subject, text, html: renderHtml({ ...input, name, practice, until, meeting, reason }) };
}

function renderHtml(v: {
  name: string;
  practice: string;
  until: string;
  meeting: string | null;
  reason: string | null;
  demoType: DemoType;
  link: string;
  assetBase?: string;
}): string {
  const e = escapeHtml;
  const link = e(v.link);

  const detail = (label: string, value: string, last = false) => `
                <tr>
                  <td style="${LABEL}padding:12px 16px;width:44%;${last ? "" : `border-bottom:1px solid ${C.borderMuted};`}">${label}</td>
                  <td style="${BODY}padding:12px 16px;font-weight:500;${last ? "" : `border-bottom:1px solid ${C.borderMuted};`}">${value}</td>
                </tr>`;

  const tryRows = TRY_THIS.map(
    ([title, body], i) => `
                <tr>
                  <td valign="top" style="${MONO}width:36px;padding:0 0 14px 0;font-size:12px;font-weight:500;letter-spacing:.04em;color:${C.primary};">0${i + 1}</td>
                  <td style="${BODY}padding:0 0 14px 0;"><strong style="font-weight:500;color:${C.foreground};">${title}</strong><br><span style="color:${C.muted};">${body}</span></td>
                </tr>`,
  ).join("");

  const reasonRow = v.reason
    ? `
        <tr>
          <td style="${PAD}padding-bottom:24px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.primarySoft};border-left:2px solid ${C.primary};">
              <tr>
                <td style="padding:16px 20px;">
                  <p style="${LABEL}margin:0 0 8px 0;">Ne-ați scris</p>
                  <p style="${BODY}margin:0 0 8px 0;color:${C.foreground};">„${e(v.reason)}”</p>
                  <p style="${BODY}margin:0;color:${C.muted};">În cabinetul demo puteți vedea exact asta, pe date fictive, fără niciun risc.</p>
                </td>
              </tr>
            </table>
          </td>
        </tr>`
    : "";

  const meetingRow = v.meeting
    ? `
        <tr>
          <td style="${PAD}padding-top:8px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.surface};">
              <tr><td style="${BODY}padding:16px 20px;">${e(v.meeting)}</td></tr>
            </table>
          </td>
        </tr>`
    : "";

  const rows = `${introRow({
    eyebrow: "Acces personal · 14 zile",
    title: `Bună ziua, ${e(v.name)}`,
    intro: `Vă mulțumim pentru interesul față de NeuralMed. Am pregătit un cabinet demo pentru
              <strong style="font-weight:500;color:${C.foreground};">${e(v.practice)}</strong>: un cabinet complet, cu pacienți și
              programări fictive, în care puteți încerca aplicația în ritmul dumneavoastră.`,
  })}${reasonRow}
        <tr>
          <td style="${PAD}">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td align="center" bgcolor="${C.primary}" style="background:${C.primary};border:1px solid ${C.primary};">
                  <a href="${link}" target="_blank" style="${MONO}display:block;padding:20px 24px;font-size:14px;font-weight:500;letter-spacing:.04em;text-transform:uppercase;color:#FFFFFF;text-decoration:none;">Intră în cabinetul demo&nbsp;&rarr;</a>
                </td>
              </tr>
            </table>
            <p style="${EYEBROW}margin:12px 0 0 0;text-align:center;">Fără parolă · orice dispozitiv · valabil până pe ${e(v.until)}</p>
          </td>
        </tr>

        <tr>
          <td style="${PAD}padding-top:32px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid ${C.borderMuted};border-collapse:collapse;">
              <tr><td colspan="2" style="${LABEL}padding:10px 16px;background:${C.surface};border-bottom:1px solid ${C.borderMuted};">Detaliile cererii</td></tr>
              ${detail("Cabinet", e(v.practice))}
              ${detail("Persoana de contact", e(v.name))}
              ${detail("Ce ați cerut", TYPE_LABEL[v.demoType])}
              ${detail("Acces valabil până pe", e(v.until), true)}
            </table>
          </td>
        </tr>

        <tr>
          <td style="${PAD}padding-top:32px;">
            <p style="${LABEL}margin:0 0 16px 0;">Ce puteți încerca</p>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${tryRows}
            </table>
          </td>
        </tr>${meetingRow}${signatureRow()}`;

  return brandedEmail({
    title: "Cabinetul demo NeuralMed",
    preheader: `Cabinetul demo pentru ${e(v.practice)} este pregătit. Intrați cu un singur clic, fără parolă.`,
    tag: "Cabinet demo",
    rows,
    assetBase: v.assetBase,
    footer: [
      `Butonul nu funcționează? <a href="${link}" target="_blank" style="color:${C.primary};text-decoration:underline;">Deschideți cabinetul demo de aici</a>.`,
      "Primiți acest e-mail pentru că ați cerut acces la cabinetul demo pe neuralmed.io. Linkul este personal: nu îl redirecționați. Datele din cabinetul demo sunt fictive și se resetează în fiecare noapte.",
    ],
  });
}
