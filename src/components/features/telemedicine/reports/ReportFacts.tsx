import type { CallFacts } from "@/features/telemedicine/server/reports";
import { OUTCOME_LABEL } from "@/features/telemedicine/outcome";
import { formatAppTime } from "@/lib/datetime";

const hm = (iso: string | null) => (iso ? formatAppTime(iso, "HH:mm") : "—");

/** The call's facts beside a «Nu s-a ținut»: milestones and counts, no content. */
export function ReportFacts({ facts }: { facts: CallFacts }) {
  const rows: [string, string][] = [
    ["Închisă ca", facts.outcome ? OUTCOME_LABEL[facts.outcome] : "—"],
    ["Medicul a intrat", hm(facts.doctorJoinedAt)],
    ["Pacientul primit", hm(facts.admittedAt)],
    ["Încheiată", hm(facts.endedAt)],
    ["Durata", facts.minutes === null ? "—" : `${facts.minutes} min`],
    [
      "Incidente",
      facts.incidents === 0
        ? "niciunul"
        : `${facts.incidents}${facts.connectionLost ? `, din care ${facts.connectionLost === 1 ? "o legătură pierdută" : `${facts.connectionLost} legături pierdute`}` : ""}`,
    ],
  ];
  return (
    <dl className="grid gap-1.5 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="grid grid-cols-[9rem_1fr] gap-3">
          <dt className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
