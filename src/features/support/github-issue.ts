import {
  SUPPORT_CATEGORY_LABEL,
  formatTicketNumber,
  type SupportCategory,
} from "@/features/support/support";

// Platformă › Suport › «Creează issue în GitHub» (#225): the issue a
// sesizare becomes in the (private) product repository. It names the
// sesizare's number and links back to it; the sender's e-mail never goes in.

const LABELS: Record<SupportCategory, string> = {
  bug: "bug",
  improvement: "enhancement",
  feature: "enhancement",
  question: "question",
};

const DEMO_KIND_LABEL = { prospect: "Prospect", staff: "Echipa NeuralMed", org: "Cabinet real în demo" } as const;

export type IssueSource = {
  number: number;
  category: SupportCategory;
  subject: string;
  source: "cabinet" | "demo";
  demoKind: keyof typeof DEMO_KIND_LABEL | null;
  /** The cabinet's name, or who the demo visitor is. */
  origin: string;
  pagePath: string | null;
  appVersion: string | null;
  /** The sesizare's first message. */
  description: string;
  /** The sesizare in Platformă › Suport. */
  platformUrl: string;
};

export function githubIssueFor(t: IssueSource): { title: string; body: string; labels: string[] } {
  const number = formatTicketNumber(t.number);
  const source = t.source === "demo" ? `Demo · ${t.demoKind ? DEMO_KIND_LABEL[t.demoKind] : "vizitator"}` : "Cabinet";
  const rows = [
    ["Sesizare", `[${number}](${t.platformUrl})`],
    ["Tip", SUPPORT_CATEGORY_LABEL[t.category]],
    ["Sursă", source],
    ["Trimisă de", t.origin],
    ["Ecran", t.pagePath ? `\`${t.pagePath}\`` : "—"],
    ["Versiune", t.appVersion ? `\`${t.appVersion}\`` : "—"],
  ];
  const quoted = t.description
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");
  const body = [
    `Din Platformă › Suport, sesizarea ${number}.`,
    "",
    "| | |",
    "|---|---|",
    ...rows.map(([k, v]) => `| ${k} | ${v.replace(/\|/g, "\\|")} |`),
    "",
    "### Descriere",
    "",
    quoted,
  ].join("\n");
  return { title: `[${number}] ${t.subject}`, body, labels: [LABELS[t.category], "needs-triage"] };
}
