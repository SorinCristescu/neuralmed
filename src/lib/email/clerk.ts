import { PLATFORM_ROLE_LABEL, type PlatformRole } from "@/lib/auth/platform-capabilities";
import {
  actionRow,
  brandedEmail,
  C,
  calloutRow,
  detailsRow,
  escapeHtml,
  introRow,
  noteRow,
  signatureRow,
  teamSignOffRow,
} from "@/lib/email/branded";
import { verificationCodeEmail } from "@/lib/email/verification-code";
import { SPECIALTIES } from "@/features/onboarding/specialties";

// The Clerk e-mails we deliver ourselves, in Romanian on the NeuralMed frame.
// Clerk renders nothing for a template whose "Delivered by Clerk" is off: it
// fires email.created with the template variables in `data.data` (nested:
// `org.name` arrives as { org: { name } }) and the webhook
// (src/app/api/webhooks/clerk/route.ts) sends what clerkEmail returns.
//
// Clerk formats dates and durations in English ("21 October 2026, 12:31
// EEST", "1 hour"); ro() translates the words and keeps the numbers.

export type ClerkEmail = { subject: string; text: string; html: string };

type Vars = Record<string, unknown>;

/** A template variable by its Clerk name ("org.name"), nested or flat. */
function v(vars: Vars, path: string): string | null {
  const flat = vars[path];
  const found =
    flat !== undefined
      ? flat
      : path.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Vars)[k] : undefined), vars);
  if (typeof found === "number") return String(found);
  return typeof found === "string" && found.trim() !== "" ? found.trim() : null;
}

function meta(vars: Vars, path: string): Vars {
  const m = path.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Vars)[k] : undefined), vars);
  return m && typeof m === "object" ? (m as Vars) : {};
}

const RO_WORDS: Record<string, string> = {
  january: "ianuarie", february: "februarie", march: "martie", april: "aprilie", may: "mai", june: "iunie",
  july: "iulie", august: "august", september: "septembrie", october: "octombrie", november: "noiembrie",
  december: "decembrie", monday: "luni", tuesday: "marți", wednesday: "miercuri", thursday: "joi",
  friday: "vineri", saturday: "sâmbătă", sunday: "duminică", minute: "minut", minutes: "minute",
  hour: "oră", hours: "ore", day: "zi", days: "zile", second: "secundă", seconds: "secunde", at: "la", and: "și",
};

/** Clerk's English dates and durations, in Romanian words. */
export function ro(s: string): string {
  return s.replace(/[A-Za-z]+/g, (w) => RO_WORDS[w.toLowerCase()] ?? w);
}

/** "1 zi", "5 zile", "30 de zile": Romanian takes "de" from 20 up. */
export function zile(n: number): string {
  if (n === 1) return "1 zi";
  return n >= 20 && (n % 100 === 0 || n % 100 >= 20) ? `${n} de zile` : `${n} zile`;
}

const CLINICAL_ROLE: Record<string, string> = {
  physician: "Medic",
  assistant: "Asistent",
  receptionist: "Recepționer",
  none: "Administrator",
};

const SIGN_IN_METHOD: Record<string, string> = {
  email_code: "Cod pe e-mail",
  oauth_google: "Google",
  google: "Google",
  email_link: "Link pe e-mail",
  password: "Parolă",
  passkey: "Passkey",
  ticket: "Link de acces",
};

const MEMBERS_PAGE = "/account";

const lines = (...parts: (string | null | false | undefined)[]) =>
  parts.filter((p): p is string => typeof p === "string").join("\n");

/** Cabinet invitation: an admin invited a colleague (organizations.createOrganizationInvitation). */
function organizationInvitation(vars: Vars, assetBase?: string): ClerkEmail | null {
  const link = v(vars, "action_url");
  if (!link) return null;
  const org = v(vars, "org.name") ?? "cabinetul";
  const days = Number(v(vars, "invitation.expires_in_days")) || null;
  const pm = meta(vars, "invitation.public_metadata");
  const role = CLINICAL_ROLE[String(pm.clinicalRole ?? "")] ?? null;
  const specialty = SPECIALTIES.find((s) => s.value === pm.specialty)?.label ?? null;
  const roleLine = role ? [role, specialty].filter(Boolean).join(" · ") : null;
  const e = escapeHtml;

  const subject = `${org} vă invită în echipă pe NeuralMed`;
  const text = lines(
    "Bună ziua,",
    "",
    `Ați fost invitat(ă) să vă alăturați cabinetului ${org} pe NeuralMed, unde echipa lucrează cu programările, fișele pacienților și notele de consultație.`,
    roleLine && "",
    roleLine && `Rolul dumneavoastră: ${roleLine}`,
    days ? `Invitația este valabilă încă ${zile(days)}.` : null,
    "",
    "Acceptați invitația:",
    link,
    "",
    "Vă conectați cu un cod primit pe e-mail sau cu Google, fără parolă.",
    "",
    `Primiți acest e-mail pentru că administratorul cabinetului ${org} v-a invitat. Dacă nu vă așteptați la invitație, ignorați mesajul: fără acceptare nu se creează niciun cont.`,
    "",
    "Cu drag,",
    "Echipa NeuralMed",
  );

  const rows = [
    introRow({
      eyebrow: days ? `Invitație în echipă · valabilă ${zile(days)}` : "Invitație în echipă",
      title: `Bine ați venit în echipa ${e(org)}`,
      intro: `Ați fost invitat(ă) să vă alăturați cabinetului
              <strong style="font-weight:500;color:${C.foreground};">${e(org)}</strong> pe NeuralMed, unde echipa lucrează cu
              programările, fișele pacienților și notele de consultație.`,
    }),
    actionRow({ href: e(link), label: "Acceptă invitația" }),
    detailsRow({
      heading: "Invitația",
      top: 32,
      rows: [
        ["Cabinet", e(org)],
        ...(roleLine ? ([["Rolul dumneavoastră", e(roleLine)]] as [string, string][]) : []),
        ...(days ? ([["Valabilă încă", zile(days)]] as [string, string][]) : []),
      ],
    }),
    noteRow("Vă conectați cu un cod primit pe e-mail sau cu Google, fără parolă."),
    signatureRow(),
  ].join("");

  return {
    subject,
    text,
    html: brandedEmail({
      title: "Invitație în echipă · NeuralMed",
      preheader: `Acceptați invitația și intrați în cabinetul ${e(org)}.`,
      tag: "Invitație",
      rows,
      assetBase,
      footer: [
        `Butonul nu funcționează? <a href="${e(link)}" target="_blank" style="color:${C.primary};text-decoration:underline;">Acceptați invitația de aici</a>.`,
        `Primiți acest e-mail pentru că administratorul cabinetului ${e(org)} v-a invitat. Dacă nu vă așteptați la invitație, ignorați mesajul: fără acceptare nu se creează niciun cont.`,
      ],
    }),
  };
}

/** Platform team invitation (invitations.createInvitation, staff only). */
function platformInvitation(vars: Vars, assetBase?: string): ClerkEmail | null {
  const link = v(vars, "action_url");
  if (!link) return null;
  const days = Number(v(vars, "invitation.expires_in_days")) || null;
  const roleKey = meta(vars, "invitation.public_metadata").platformRole as PlatformRole | undefined;
  const role = roleKey ? (PLATFORM_ROLE_LABEL[roleKey] ?? null) : null;
  const e = escapeHtml;

  const subject = "Invitație în echipa NeuralMed";
  const text = lines(
    "Bună ziua,",
    "",
    "Ați fost invitat(ă) în consola platformei NeuralMed, unde echipa gestionează cabinetele, cererile demo și automatizările.",
    role && "",
    role && `Rol: ${role}`,
    days ? `Invitația este valabilă încă ${zile(days)}.` : null,
    "",
    "Acceptați invitația:",
    link,
    "",
    "Primiți acest e-mail pentru că un administrator NeuralMed v-a invitat în echipa platformei. Dacă nu vă așteptați la invitație, ignorați mesajul.",
    "",
    "Cu drag,",
    "Echipa NeuralMed",
  );

  const rows = [
    introRow({
      eyebrow: days ? `Echipa platformei · valabilă ${zile(days)}` : "Echipa platformei",
      title: "Bine ați venit în echipa NeuralMed",
      intro:
        "Ați fost invitat(ă) în consola platformei NeuralMed, unde echipa gestionează cabinetele, cererile demo și automatizările.",
    }),
    actionRow({ href: e(link), label: "Acceptă invitația", note: "Fără parolă · cod pe e-mail sau Google" }),
    ...(role || days
      ? [
          detailsRow({
            heading: "Invitația",
            top: 32,
            rows: [
              ...(role ? ([["Rol", e(role)]] as [string, string][]) : []),
              ...(days ? ([["Valabilă încă", zile(days)]] as [string, string][]) : []),
            ],
          }),
        ]
      : []),
    signatureRow(),
  ].join("");

  return {
    subject,
    text,
    html: brandedEmail({
      title: "Invitație în echipa NeuralMed",
      preheader: "Acceptați invitația în consola platformei NeuralMed.",
      tag: "Invitație",
      rows,
      assetBase,
      footer: [
        `Butonul nu funcționează? <a href="${e(link)}" target="_blank" style="color:${C.primary};text-decoration:underline;">Acceptați invitația de aici</a>.`,
        "Primiți acest e-mail pentru că un administrator NeuralMed v-a invitat în echipa platformei. Dacă nu vă așteptați la invitație, ignorați mesajul.",
      ],
    }),
  };
}

/** To the cabinet's admins: someone accepted an invitation. */
function invitationAccepted(vars: Vars, assetBase?: string, appUrl?: string): ClerkEmail | null {
  const who = v(vars, "email_address");
  if (!who) return null;
  const org = v(vars, "org.name") ?? "cabinet";
  const link = `${(appUrl ?? "https://neuralmed.io").replace(/\/$/, "")}${MEMBERS_PAGE}`;
  const e = escapeHtml;

  const subject = `${who} s-a alăturat cabinetului ${org}`;
  const text = lines(
    "Bună ziua,",
    "",
    `${who} a acceptat invitația și are acum acces la cabinetul ${org}.`,
    "",
    "Vedeți echipa cabinetului:",
    link,
    "",
    `Primiți acest e-mail pentru că sunteți administrator al cabinetului ${org}.`,
    "",
    "Echipa NeuralMed",
  );

  const rows = [
    introRow({
      eyebrow: "Membru nou",
      title: `Un coleg nou în ${e(org)}`,
      intro: `<strong style="font-weight:500;color:${C.foreground};">${e(who)}</strong> a acceptat invitația și are acum acces la cabinet.`,
    }),
    actionRow({ href: e(link), label: "Vezi echipa cabinetului" }),
    teamSignOffRow(),
  ].join("");

  return {
    subject,
    text,
    html: brandedEmail({
      title: "Membru nou · NeuralMed",
      preheader: `${e(who)} s-a alăturat cabinetului ${e(org)}.`,
      tag: "Echipă",
      rows,
      assetBase,
      footer: [
        `Primiți acest e-mail pentru că sunteți administrator al cabinetului ${e(org)}.`,
        "Mesaj automat. Pentru întrebări scrieți-ne la office@neuralmed.io.",
      ],
    }),
  };
}

/** Security notice: a sign-in from a device we have not seen. */
function newDeviceSignIn(vars: Vars, assetBase?: string): ClerkEmail {
  const when = v(vars, "session_created_at");
  const device = [v(vars, "browser_name"), v(vars, "operating_system")].filter(Boolean).join(" · ") || null;
  const location = v(vars, "location");
  const ip = v(vars, "ip_address");
  const methodRaw = v(vars, "sign_in_method");
  const method = methodRaw ? (SIGN_IN_METHOD[methodRaw.toLowerCase().replace(/[\s-]+/g, "_")] ?? methodRaw) : null;
  const revoke = v(vars, "revoke_session_url");
  const e = escapeHtml;

  const details: [string, string | null][] = [
    ["Când", when && ro(when)],
    ["Dispozitiv", device],
    ["Locație", location],
    ["Adresa IP", ip],
    ["Metoda", method],
  ];
  const known = details.filter((d): d is [string, string] => d[1] !== null);

  const subject = "Conectare nouă în contul dumneavoastră NeuralMed";
  const text = lines(
    "Bună ziua,",
    "",
    "V-ați conectat la NeuralMed de pe un dispozitiv nou. Dacă ați fost dumneavoastră, nu trebuie să faceți nimic.",
    "",
    ...known.map(([l, val]) => `${l}: ${val}`),
    "",
    "Nu ați fost dumneavoastră? Închideți sesiunea imediat:",
    revoke ?? "răspundeți la acest e-mail sau scrieți-ne la office@neuralmed.io.",
    "",
    "Primiți acest e-mail pentru siguranța contului dumneavoastră NeuralMed. Îl trimitem la fiecare conectare de pe un dispozitiv nou.",
    "",
    "Echipa NeuralMed",
  );

  const rows = [
    introRow({
      eyebrow: "Dispozitiv nou",
      title: "V-ați conectat de pe un dispozitiv nou",
      intro: "Dacă ați fost dumneavoastră, nu trebuie să faceți nimic.",
    }),
    ...(known.length
      ? [detailsRow({ heading: "Conectarea", top: 0, rows: known.map(([l, val]) => [l, e(val)] as [string, string]) })]
      : []),
    calloutRow({
      label: "Nu ați fost dumneavoastră?",
      body: revoke
        ? "Închideți sesiunea imediat din butonul de mai jos și scrieți-ne la office@neuralmed.io."
        : "Scrieți-ne imediat la office@neuralmed.io.",
      tone: "warning",
    }),
    ...(revoke ? [actionRow({ href: e(revoke), label: "Nu am fost eu — închide sesiunea", top: 24 })] : []),
    teamSignOffRow(),
  ].join("");

  return {
    subject,
    text,
    html: brandedEmail({
      title: "Conectare nouă · NeuralMed",
      preheader: "O conectare nouă în contul dumneavoastră. Dacă ați fost dumneavoastră, nu trebuie să faceți nimic.",
      tag: "Securitate",
      rows,
      assetBase,
      footer: [
        "Primiți acest e-mail pentru siguranța contului dumneavoastră NeuralMed. Îl trimitem la fiecare conectare de pe un dispozitiv nou.",
        "Mesaj automat. Pentru întrebări scrieți-ne la office@neuralmed.io.",
      ],
    }),
  };
}

/** Security notice: too many failed attempts locked the account for a while. */
function accountLocked(vars: Vars, assetBase?: string): ClerkEmail {
  const lockedAt = v(vars, "locked_date");
  const unlock = v(vars, "unlock_time");
  const attempts = v(vars, "failed_attempts");
  const duration = v(vars, "lockout_duration");
  const e = escapeHtml;

  const known = (
    [
      ["Blocat la", lockedAt && ro(lockedAt)],
      ["Se deblochează la", unlock && ro(unlock)],
      ["Încercări nereușite", attempts],
    ] as [string, string | null][]
  ).filter((d): d is [string, string] => d[1] !== null);

  const title = unlock ? `Contul este blocat până la ${ro(unlock)}` : "Contul este blocat temporar";
  const intro = `După ${attempts ? `${attempts} încercări` : "mai multe încercări"} nereușite de conectare am blocat contul${duration ? ` pentru ${ro(duration)}` : " temporar"}, ca să-l protejăm.`;

  const subject = "Contul dumneavoastră NeuralMed este blocat temporar";
  const text = lines(
    "Bună ziua,",
    "",
    intro,
    "",
    ...known.map(([l, val]) => `${l}: ${val}`),
    "",
    "Nu ați fost dumneavoastră? Răspundeți la acest e-mail.",
    "",
    "Primiți acest e-mail pentru siguranța contului dumneavoastră NeuralMed.",
    "",
    "Cu drag,",
    "Echipa NeuralMed",
  );

  const rows = [
    introRow({ eyebrow: "Blocare temporară", title: e(title), intro: e(intro) }),
    ...(known.length
      ? [detailsRow({ heading: "Blocarea", top: 0, rows: known.map(([l, val]) => [l, e(val)] as [string, string]) })]
      : []),
    calloutRow({
      label: "Nu ați fost dumneavoastră?",
      body: "Cineva poate încerca să intre în contul dumneavoastră. Răspundeți la acest e-mail și verificăm împreună.",
      tone: "warning",
    }),
    signatureRow(),
  ].join("");

  return {
    subject,
    text,
    html: brandedEmail({
      title: "Cont blocat temporar · NeuralMed",
      preheader: e(intro),
      tag: "Securitate",
      rows,
      assetBase,
      footer: ["Primiți acest e-mail pentru siguranța contului dumneavoastră NeuralMed."],
    }),
  };
}

/** Security notice to the OLD address: the account's e-mail changed. */
function primaryEmailChanged(vars: Vars, assetBase?: string): ClerkEmail {
  const next = v(vars, "new_email_address");
  const e = escapeHtml;
  const intro = next
    ? `Contul dumneavoastră folosește de acum adresa ${next}. Codurile de conectare și notificările ajung acolo.`
    : "Contul dumneavoastră folosește de acum o altă adresă de e-mail. Codurile de conectare și notificările ajung acolo.";

  const subject = "Adresa de e-mail a contului NeuralMed a fost schimbată";
  const text = lines(
    "Bună ziua,",
    "",
    intro,
    "",
    "Nu ați făcut dumneavoastră schimbarea? Răspundeți imediat la acest e-mail.",
    "",
    "Primiți acest e-mail pe vechea adresă, pentru siguranța contului dumneavoastră NeuralMed.",
    "",
    "Cu drag,",
    "Echipa NeuralMed",
  );

  const rows = [
    introRow({
      eyebrow: "Adresă schimbată",
      title: "Adresa de e-mail a fost schimbată",
      intro: next
        ? `Contul dumneavoastră folosește de acum adresa
              <strong style="font-weight:500;color:${C.foreground};">${e(next)}</strong>. Codurile de conectare și notificările ajung acolo.`
        : e(intro),
    }),
    calloutRow({
      label: "Nu ați făcut dumneavoastră schimbarea?",
      body: "Răspundeți imediat la acest e-mail și vă ajutăm să recuperați contul.",
      tone: "warning",
      top: 0,
    }),
    signatureRow(),
  ].join("");

  return {
    subject,
    text,
    html: brandedEmail({
      title: "Adresă de e-mail schimbată · NeuralMed",
      preheader: "Adresa de e-mail a contului dumneavoastră NeuralMed a fost schimbată.",
      tag: "Securitate",
      rows,
      assetBase,
      footer: ["Primiți acest e-mail pe vechea adresă, pentru siguranța contului dumneavoastră NeuralMed."],
    }),
  };
}

function verificationCode(vars: Vars, subject: unknown, assetBase?: string): ClerkEmail | null {
  const code =
    v(vars, "otp_code") ?? (typeof subject === "string" ? (subject.match(/\b(\d{6})\b/)?.[1] ?? null) : null);
  if (!code) return null;
  const requestedFrom = [v(vars, "requested_by"), v(vars, "requested_from")].filter(Boolean).join(", ");
  return verificationCodeEmail({ code, requestedFrom: requestedFrom || null, assetBase });
}

/** The slugs we deliver. Turn off "Delivered by Clerk" only for these. */
export const CLERK_SLUGS = [
  "verification_code",
  "organization_invitation",
  "invitation",
  "organization_invitation_accepted",
  "new_device_sign_in",
  "account_locked",
  "primary_email_address_changed",
] as const;

/**
 * Our e-mail for a Clerk email.created payload (`event.data`), or null when
 * the slug is not ours or a variable it cannot do without is missing.
 */
export function clerkEmail(
  email: Record<string, unknown>,
  opts: { assetBase?: string; appUrl?: string } = {},
): ClerkEmail | null {
  const vars = (email.data ?? {}) as Vars;
  switch (email.slug) {
    case "verification_code":
      return verificationCode(vars, email.subject, opts.assetBase);
    case "organization_invitation":
      return organizationInvitation(vars, opts.assetBase);
    case "invitation":
      return platformInvitation(vars, opts.assetBase);
    case "organization_invitation_accepted":
      return invitationAccepted(vars, opts.assetBase, opts.appUrl);
    case "new_device_sign_in":
      return newDeviceSignIn(vars, opts.assetBase);
    case "account_locked":
      return accountLocked(vars, opts.assetBase);
    case "primary_email_address_changed":
      return primaryEmailChanged(vars, opts.assetBase);
    default:
      return null;
  }
}
