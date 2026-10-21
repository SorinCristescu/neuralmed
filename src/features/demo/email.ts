import type { DemoType } from "@/features/platform/demoSchema";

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

// DESIGN.md tokens (src/app/globals.css), light theme: flat, borders over
// shadows, indigo only where you act, Inter titles over Geist Mono text.
const C = {
  primary: "#4A6AF6",
  primarySoft: "#E9EDFE",
  foreground: "#000000",
  ink: "#202020",
  muted: "#616060",
  faint: "#9E9E9E",
  surface: "#F2F0EE",
  borderMuted: "#D8D5D0",
} as const;
const SANS = "font-family:Inter,'Helvetica Neue',Helvetica,Arial,sans-serif;";
const MONO = "font-family:'Geist Mono',ui-monospace,'SF Mono',Menlo,Consolas,'Courier New',monospace;";
const LABEL = `${MONO}font-size:12px;font-weight:500;letter-spacing:.04em;text-transform:uppercase;color:${C.muted};`;
const EYEBROW = `${MONO}font-size:11px;letter-spacing:.04em;text-transform:uppercase;color:${C.faint};`;
const BODY = `${MONO}font-size:14px;line-height:21px;color:${C.ink};`;

const fmtDay = (d: Date) =>
  d.toLocaleDateString("ro-RO", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Bucharest" });

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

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
  const base = (v.assetBase ?? "https://neuralmed.io").replace(/\/$/, "");
  const e = escapeHtml;
  const link = e(v.link);
  const pad = "padding-left:32px;padding-right:32px;";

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

  return `<!doctype html>
<html lang="ro">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>Cabinetul demo NeuralMed</title>
<link href="https://fonts.googleapis.com/css2?family=Geist+Mono:wght@400;500&family=Inter:wght@600;700&display=swap" rel="stylesheet">
</head>
<body style="margin:0;padding:0;background:${C.surface};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">Cabinetul demo pentru ${e(v.practice)} este pregătit. Intrați cu un singur clic, fără parolă.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.surface};">
  <tr>
    <td align="center" style="padding:40px 16px;">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#FFFFFF;border:1px solid ${C.ink};">

        <tr>
          <td style="${pad}padding-top:24px;padding-bottom:24px;border-bottom:1px solid ${C.borderMuted};">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td valign="middle">
                  <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                    <tr>
                      <td valign="middle" style="padding-right:8px;"><img src="${base}/assets/email/mark@2x.png" width="36" height="36" alt="" style="display:block;border:0;"></td>
                      <td valign="middle"><img src="${base}/assets/email/wordmark-black@2x.png" width="138" height="20" alt="NeuralMed" style="display:block;border:0;"></td>
                    </tr>
                  </table>
                </td>
                <td valign="middle" align="right" style="${EYEBROW}">Cabinet demo</td>
              </tr>
            </table>
          </td>
        </tr>

        <tr>
          <td style="${pad}padding-top:32px;">
            <p style="${EYEBROW}margin:0 0 8px 0;">Acces personal · 14 zile</p>
            <h1 style="${SANS}margin:0 0 16px 0;font-size:24px;line-height:29px;font-weight:700;letter-spacing:-.025em;color:${C.foreground};">Bună ziua, ${e(v.name)}</h1>
            <p style="${BODY}margin:0 0 24px 0;">
              Vă mulțumim pentru interesul față de NeuralMed. Am pregătit un cabinet demo pentru
              <strong style="font-weight:500;color:${C.foreground};">${e(v.practice)}</strong>: un cabinet complet, cu pacienți și
              programări fictive, în care puteți încerca aplicația în ritmul dumneavoastră.
            </p>
          </td>
        </tr>
${
  v.reason
    ? `
        <tr>
          <td style="${pad}padding-bottom:24px;">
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
    : ""
}
        <tr>
          <td style="${pad}">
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
          <td style="${pad}padding-top:32px;">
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
          <td style="${pad}padding-top:32px;">
            <p style="${LABEL}margin:0 0 16px 0;">Ce puteți încerca</p>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${tryRows}
            </table>
          </td>
        </tr>
${
  v.meeting
    ? `
        <tr>
          <td style="${pad}padding-top:8px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.surface};">
              <tr><td style="${BODY}padding:16px 20px;">${e(v.meeting)}</td></tr>
            </table>
          </td>
        </tr>`
    : ""
}
        <tr>
          <td style="${pad}padding-top:32px;padding-bottom:32px;">
            <p style="${BODY}margin:0 0 16px 0;">
              Aveți întrebări? Răspundeți direct la acest e-mail sau scrieți-ne la
              <a href="mailto:office@neuralmed.io" style="color:${C.primary};text-decoration:underline;">office@neuralmed.io</a>.
            </p>
            <p style="${BODY}margin:0;">Cu drag,<br><span style="${SANS}font-weight:600;color:${C.foreground};">Echipa NeuralMed</span></p>
          </td>
        </tr>

        <tr>
          <td style="${pad}padding-top:20px;padding-bottom:20px;background:${C.surface};border-top:1px solid ${C.borderMuted};">
            <p style="${MONO}margin:0 0 8px 0;font-size:12px;line-height:18px;color:${C.muted};">
              Butonul nu funcționează? <a href="${link}" target="_blank" style="color:${C.primary};text-decoration:underline;">Deschideți cabinetul demo de aici</a>.
            </p>
            <p style="${MONO}margin:0;font-size:12px;line-height:18px;color:${C.faint};">
              Primiți acest e-mail pentru că ați cerut acces la cabinetul demo pe neuralmed.io. Linkul este personal: nu îl
              redirecționați. Datele din cabinetul demo sunt fictive și se resetează în fiecare noapte.
            </p>
          </td>
        </tr>
      </table>
      <p style="${EYEBROW}margin:16px 0 0 0;">NeuralMed · neuralmed.io</p>
    </td>
  </tr>
</table>
</body>
</html>`;
}
