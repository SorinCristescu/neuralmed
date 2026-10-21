import type { DemoType } from "@/features/platform/demoSchema";

// The e-mail that carries a prospect's demo access link. Plain text (Resend
// text body, or a mailto: draft when Resend is not configured). No PHI: the
// prospect's own name and practice only.

export type DemoAccessEmail = { to?: string; subject: string; text: string };

const MEETING_LINE: Record<DemoType, string | null> = {
  link: null,
  online:
    "Pentru demonstrația online (o oră, pe video-call) vă confirmăm separat ziua și ora; linkul pentru call vine odată cu confirmarea.",
  onsite: "Pentru demonstrația la cabinet vă confirmăm separat ziua vizitei.",
};

const fmtDay = (d: Date) =>
  d.toLocaleDateString("ro-RO", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Bucharest" });

export function demoAccessEmail(input: {
  contactName: string;
  practiceName: string;
  demoType: DemoType;
  link: string;
  expiresAt: Date;
}): DemoAccessEmail {
  const meeting = MEETING_LINE[input.demoType];
  const text = [
    `Bună ziua, ${input.contactName.trim()},`,
    "",
    `Cabinetul demo NeuralMed pentru ${input.practiceName.trim()} este pregătit: un cabinet complet, cu pacienți și programări fictive, în care puteți încerca aplicația în ritmul dumneavoastră.`,
    "",
    "Intrați aici:",
    input.link,
    "",
    `Linkul este personal și valabil până pe ${fmtDay(input.expiresAt)}. Îl puteți deschide de câte ori doriți, de pe orice dispozitiv, fără parolă. Datele din cabinetul demo sunt fictive și se resetează în fiecare noapte.`,
    ...(meeting ? ["", meeting] : []),
    "",
    "Dacă aveți întrebări, răspundeți la acest e-mail sau scrieți-ne la contact@neuralmed.ro.",
    "",
    "Echipa NeuralMed",
  ].join("\n");
  return { subject: "Accesul dumneavoastră la cabinetul demo NeuralMed", text };
}
