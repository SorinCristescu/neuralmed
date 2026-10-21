// The frame every NeuralMed e-mail shares (DESIGN.md, light theme): flat
// (radius 0), borders over shadows, the BrandLock (indigo square mark +
// black wordmark, as PNG: no SVG in Gmail), Inter titles over Geist Mono
// text with uppercase +0.04em labels, indigo only where you act.
//
// E-mail rules: tables and inline styles only (Outlook ignores most CSS),
// absolute image URLs, web fonts with system fallbacks (Gmail strips them).
// Callers pass rows of already-escaped HTML (escapeHtml every value a person
// typed).

export const C = {
  primary: "#4A6AF6",
  primarySoft: "#E9EDFE",
  foreground: "#000000",
  ink: "#202020",
  muted: "#616060",
  faint: "#9E9E9E",
  surface: "#F2F0EE",
  borderMuted: "#D8D5D0",
  warning: "#D98A00",
  warningSoft: "#FBEFD2",
} as const;

export const SANS = "font-family:Inter,'Helvetica Neue',Helvetica,Arial,sans-serif;";
export const MONO = "font-family:'Geist Mono',ui-monospace,'SF Mono',Menlo,Consolas,'Courier New',monospace;";
export const LABEL = `${MONO}font-size:12px;font-weight:500;letter-spacing:.04em;text-transform:uppercase;color:${C.muted};`;
export const EYEBROW = `${MONO}font-size:11px;letter-spacing:.04em;text-transform:uppercase;color:${C.faint};`;
export const BODY = `${MONO}font-size:14px;line-height:21px;color:${C.ink};`;
/** Left/right padding of every content row. */
export const PAD = "padding-left:32px;padding-right:32px;";

export const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** Absolute base for the brand images; the public site by default. */
export function emailAssetBase(explicit?: string): string {
  return (explicit ?? "https://neuralmed.io").replace(/\/$/, "");
}

/** Eyebrow + Inter title + intro paragraph: how every e-mail opens. */
export function introRow(v: { eyebrow: string; title: string; intro: string }): string {
  return `
        <tr>
          <td style="${PAD}padding-top:32px;">
            <p style="${EYEBROW}margin:0 0 8px 0;">${v.eyebrow}</p>
            <h1 style="${SANS}margin:0 0 16px 0;font-size:24px;line-height:29px;font-weight:700;letter-spacing:-.025em;color:${C.foreground};">${v.title}</h1>
            <p style="${BODY}margin:0 0 24px 0;">${v.intro}</p>
          </td>
        </tr>`;
}

/** The single action: a full-width indigo bar, mono uppercase, with an optional eyebrow note under it. */
export function actionRow(v: { href: string; label: string; note?: string; top?: number }): string {
  return `
        <tr>
          <td style="${PAD}padding-top:${v.top ?? 0}px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td align="center" bgcolor="${C.primary}" style="background:${C.primary};border:1px solid ${C.primary};">
                  <a href="${v.href}" target="_blank" style="${MONO}display:block;padding:20px 24px;font-size:14px;font-weight:500;letter-spacing:.04em;text-transform:uppercase;color:#FFFFFF;text-decoration:none;">${v.label}&nbsp;&rarr;</a>
                </td>
              </tr>
            </table>${v.note ? `
            <p style="${EYEBROW}margin:12px 0 0 0;text-align:center;">${v.note}</p>` : ""}
          </td>
        </tr>`;
}

/** A details frame: a surface heading row over LABEL / BODY rows. Values are already escaped. */
export function detailsRow(v: { heading: string; rows: [label: string, value: string][]; top?: number }): string {
  const cells = v.rows
    .map(([label, value], i) => {
      const rule = i === v.rows.length - 1 ? "" : `border-bottom:1px solid ${C.borderMuted};`;
      return `
              <tr>
                <td style="${LABEL}padding:12px 16px;width:44%;${rule}">${label}</td>
                <td style="${BODY}padding:12px 16px;font-weight:500;${rule}">${value}</td>
              </tr>`;
    })
    .join("");
  return `
        <tr>
          <td style="${PAD}padding-top:${v.top ?? 24}px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid ${C.borderMuted};border-collapse:collapse;">
              <tr><td colspan="2" style="${LABEL}padding:10px 16px;background:${C.surface};border-bottom:1px solid ${C.borderMuted};">${v.heading}</td></tr>${cells}
            </table>
          </td>
        </tr>`;
}

/** A soft block with a 2px left rule: indigo for guidance, amber (the app's warning) for "was this you?". */
export function calloutRow(v: { label: string; body: string; tone?: "primary" | "warning"; top?: number }): string {
  const [bg, rule] = v.tone === "warning" ? [C.warningSoft, C.warning] : [C.primarySoft, C.primary];
  return `
        <tr>
          <td style="${PAD}padding-top:${v.top ?? 24}px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${bg};border-left:2px solid ${rule};">
              <tr>
                <td style="padding:16px 20px;">
                  <p style="${LABEL}margin:0 0 8px 0;">${v.label}</p>
                  <p style="${BODY}margin:0;">${v.body}</p>
                </td>
              </tr>
            </table>
          </td>
        </tr>`;
}

/** A quiet surface note (how to sign in, when a meeting is confirmed). */
export function noteRow(body: string, top = 24): string {
  return `
        <tr>
          <td style="${PAD}padding-top:${top}px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.surface};">
              <tr><td style="${BODY}padding:16px 20px;">${body}</td></tr>
            </table>
          </td>
        </tr>`;
}

/** "Echipa NeuralMed" alone, for automatic notices that expect no reply. */
export function teamSignOffRow(): string {
  return `
        <tr>
          <td style="${PAD}padding-top:32px;padding-bottom:32px;">
            <p style="${BODY}margin:0;"><span style="${SANS}font-weight:600;color:${C.foreground};">Echipa NeuralMed</span></p>
          </td>
        </tr>`;
}

/** "Cu drag, Echipa NeuralMed" with the reply line above it. */
export function signatureRow(): string {
  return `
        <tr>
          <td style="${PAD}padding-top:32px;padding-bottom:32px;">
            <p style="${BODY}margin:0 0 16px 0;">
              Aveți întrebări? Răspundeți direct la acest e-mail sau scrieți-ne la
              <a href="mailto:office@neuralmed.io" style="color:${C.primary};text-decoration:underline;">office@neuralmed.io</a>.
            </p>
            <p style="${BODY}margin:0;">Cu drag,<br><span style="${SANS}font-weight:600;color:${C.foreground};">Echipa NeuralMed</span></p>
          </td>
        </tr>`;
}

export function brandedEmail(v: {
  /** The document <title>. */
  title: string;
  /** Inbox preview line (hidden in the body). */
  preheader: string;
  /** Small label on the right of the header ("Cabinet demo", "Conectare"). */
  tag: string;
  /** Content rows (<tr>…</tr>), already escaped. */
  rows: string;
  /** Footer paragraphs (already escaped HTML). */
  footer: string[];
  assetBase?: string;
}): string {
  const base = emailAssetBase(v.assetBase);
  const footer = v.footer
    .map(
      (p, i) =>
        `<p style="${MONO}margin:${i === v.footer.length - 1 ? "0" : "0 0 8px 0"};font-size:12px;line-height:18px;color:${i === 0 ? C.muted : C.faint};">${p}</p>`,
    )
    .join("\n            ");
  return `<!doctype html>
<html lang="ro">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${v.title}</title>
<link href="https://fonts.googleapis.com/css2?family=Geist+Mono:wght@400;500&family=Inter:wght@600;700&display=swap" rel="stylesheet">
</head>
<body style="margin:0;padding:0;background:${C.surface};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${v.preheader}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.surface};">
  <tr>
    <td align="center" style="padding:40px 16px;">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#FFFFFF;border:1px solid ${C.ink};">

        <tr>
          <td style="${PAD}padding-top:24px;padding-bottom:24px;border-bottom:1px solid ${C.borderMuted};">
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
                <td valign="middle" align="right" style="${EYEBROW}">${v.tag}</td>
              </tr>
            </table>
          </td>
        </tr>
${v.rows}
        <tr>
          <td style="${PAD}padding-top:20px;padding-bottom:20px;background:${C.surface};border-top:1px solid ${C.borderMuted};">
            ${footer}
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
