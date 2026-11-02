// The information a patient receives before a Teleconsultație (HG 1133/2022,
// Anexa 2, art. 3 and 5; docs/plans/telemedicina.md, Q-A8). NeuralMed's
// template, filled from the cabinet: the admin edits only the contact and the
// technical support. Pure and client-safe; the admin's preview (#251) and the
// patient's screen before booking (#252) both render it.

/** Bump when the wording changes: a consent records the version it accepted. */
export const TELECONSULT_INFO_VERSION = "2026-11-02";

export type InfoSection = {
  key: "medic" | "contact" | "tarif" | "suport" | "limite" | "date" | "desfasurare";
  title: string;
  body: string;
};

export function teleconsultInfo(input: {
  cabinetName: string;
  contact: string;
  support: string;
  doctor?: { name: string; qualification: string };
  /** «250 lei»; absent in the admin's preview. */
  fee?: string;
}): InfoSection[] {
  const doctor = input.doctor
    ? `${input.doctor.name}, ${input.doctor.qualification}.`
    : "Numele și calificarea medicului ales.";
  const fee = input.fee
    ? `${input.fee}, stabilit de cabinet. Se plătește cu cardul, în portal, înainte de teleconsultație.`
    : "Tariful tipului de teleconsultație ales, stabilit de cabinet. Se plătește cu cardul, în portal, înainte de teleconsultație.";
  return [
    { key: "medic", title: "Medicul", body: doctor },
    { key: "contact", title: "Contactul cabinetului", body: input.contact },
    { key: "tarif", title: "Tariful și plata", body: fee },
    { key: "suport", title: "Suport tehnic", body: input.support },
    {
      key: "limite",
      title: "Limitele teleconsultației",
      body:
        "O teleconsultație nu înlocuiește examinarea fizică. Medicul poate decide că problema trebuie văzută la cabinet " +
        "și vă poate propune o consultație la cabinet. Aveți oricând dreptul să cereți o consultație la cabinet în locul " +
        "teleconsultației. Pentru urgențe sunați la 112.",
    },
    {
      key: "date",
      title: "Datele dumneavoastră",
      body:
        `${input.cabinetName} prelucrează datele dumneavoastră medicale pentru teleconsultație și le păstrează în fișa ` +
        "dumneavoastră. NeuralMed găzduiește platforma, în numele cabinetului. Apelul video merge direct între " +
        "dumneavoastră și medic, criptat, și nu se înregistrează.",
    },
    {
      key: "desfasurare",
      title: "Cum decurge",
      body:
        "Cu 10 minute înainte primiți un memento și puteți intra din portal. Verificați camera și microfonul, apoi " +
        "așteptați în sala de așteptare până vă primește medicul. La început, medicul vă poate ruga să arătați actul de " +
        "identitate la cameră. După apel, documentele emise ajung în fișa dumneavoastră din portal.",
    },
  ];
}
