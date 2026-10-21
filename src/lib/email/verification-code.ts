import { BODY, brandedEmail, C, escapeHtml, LABEL, MONO, PAD } from "@/lib/email/branded";

// The sign-in / sign-up verification code e-mail, in Romanian on the
// NeuralMed frame. Clerk generates the code and hands it to us through the
// email.created webhook (src/app/api/webhooks/clerk/route.ts); we deliver
// it through Resend, so it carries no "[Development]" prefix and no English.

/** Clerk's e-mail codes expire after 10 minutes. */
export const CODE_MINUTES = 10;

export function verificationCodeEmail(input: {
  code: string;
  /** "Chrome, macOS" or similar, when Clerk says where the request came from. */
  requestedFrom?: string | null;
  assetBase?: string;
}): { subject: string; text: string; html: string } {
  const code = input.code.trim();
  const from = input.requestedFrom?.trim() || null;
  const e = escapeHtml;
  const subject = `${code} este codul dumneavoastră NeuralMed`;

  const text = [
    "Bună ziua,",
    "",
    "Introduceți acest cod în NeuralMed ca să continuați:",
    "",
    `    ${code}`,
    "",
    `Codul este valabil ${CODE_MINUTES} minute. Nu îl transmiteți nimănui: echipa NeuralMed nu vă va cere niciodată acest cod.`,
    ...(from ? ["", `Cererea a venit de pe: ${from}`] : []),
    "",
    "Dacă nu ați cerut acest cod, ignorați e-mailul: contul dumneavoastră rămâne în siguranță.",
    "",
    "Echipa NeuralMed",
  ].join("\n");

  const rows = `
        <tr>
          <td style="${PAD}padding-top:32px;">
            <p style="${MONO}margin:0 0 8px 0;font-size:11px;letter-spacing:.04em;text-transform:uppercase;color:${C.faint};">Cod de unică folosință</p>
            <h1 style="font-family:Inter,'Helvetica Neue',Helvetica,Arial,sans-serif;margin:0 0 16px 0;font-size:24px;line-height:29px;font-weight:700;letter-spacing:-.025em;color:${C.foreground};">Codul dumneavoastră de verificare</h1>
            <p style="${BODY}margin:0 0 24px 0;">Introduceți codul de mai jos în NeuralMed ca să continuați.</p>
          </td>
        </tr>
        <tr>
          <td style="${PAD}">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid ${C.ink};">
              <tr>
                <td align="center" style="${MONO}padding:28px 16px;font-size:34px;line-height:40px;font-weight:500;letter-spacing:.35em;color:${C.foreground};">${e(code)}</td>
              </tr>
            </table>
            <p style="${MONO}margin:12px 0 0 0;font-size:11px;letter-spacing:.04em;text-transform:uppercase;color:${C.faint};text-align:center;">Valabil ${CODE_MINUTES} minute</p>
          </td>
        </tr>
        <tr>
          <td style="${PAD}padding-top:28px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.primarySoft};border-left:2px solid ${C.primary};">
              <tr>
                <td style="padding:16px 20px;">
                  <p style="${LABEL}margin:0 0 8px 0;">Pentru siguranța contului</p>
                  <p style="${BODY}margin:0;">Nu transmiteți codul nimănui. Echipa NeuralMed nu vă va cere niciodată acest cod, nici la telefon, nici pe e-mail.</p>
                </td>
              </tr>
            </table>
          </td>
        </tr>${
          from
            ? `
        <tr>
          <td style="${PAD}padding-top:20px;">
            <p style="${BODY}margin:0;color:${C.muted};">Cererea a venit de pe: <span style="color:${C.foreground};">${e(from)}</span></p>
          </td>
        </tr>`
            : ""
        }
        <tr>
          <td style="${PAD}padding-top:28px;padding-bottom:32px;">
            <p style="${BODY}margin:0 0 16px 0;">Dacă nu ați cerut acest cod, ignorați e-mailul: contul dumneavoastră rămâne în siguranță.</p>
            <p style="${BODY}margin:0;"><span style="font-family:Inter,'Helvetica Neue',Helvetica,Arial,sans-serif;font-weight:600;color:${C.foreground};">Echipa NeuralMed</span></p>
          </td>
        </tr>`;

  const html = brandedEmail({
    title: "Codul de verificare NeuralMed",
    preheader: `Codul dumneavoastră: ${e(code)}. Valabil ${CODE_MINUTES} minute.`,
    tag: "Conectare",
    rows,
    assetBase: input.assetBase,
    footer: [
      "Primiți acest e-mail pentru că s-a cerut un cod de conectare pentru această adresă pe neuralmed.io.",
      "Mesaj automat. Pentru întrebări scrieți-ne la office@neuralmed.io.",
    ],
  });
  return { subject, text, html };
}
