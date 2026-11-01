"use client";

import * as React from "react";

import {
  NMTabs,
  NMTabsContent,
  NMTabsList,
  NMTabsTrigger,
} from "@/components/nm/tabs";
import { nmButtonVariants } from "@/components/nm/button";
import { Hint } from "@/components/ui/hint";
import { specialtyLabel } from "@/features/onboarding/specialties";
import { getReportsSeries, type ReportsSeries } from "@/features/reports/server/actions";
import { REPORT_TABS, tabKeys } from "@/lib/nav/tabs";
import { useUrlTab } from "@/lib/url-tab";
import { FilterBar, type Filters } from "./FilterBar";
import dynamic from "next/dynamic";

import { fillGaps, int } from "./charts/format";
import { CHART_COLORS } from "./charts/palette";
import type { AreaChartInteractive as AreaChartType } from "./charts/AreaChartInteractive";
import type { BarChartInteractive as BarChartType } from "./charts/BarChartInteractive";
import type { BreakdownBars as BreakdownBarsType } from "./charts/BreakdownBars";

// recharts is ~110 KB gzip: the charts load after the page, not with it
// (bundle budget, TASK-080). They draw from client-fetched series anyway.
function ChartLoading() {
  return <div className="h-[250px] w-full animate-pulse bg-surface-card" aria-hidden />;
}
const AreaChartInteractive = dynamic(
  () => import("./charts/AreaChartInteractive").then((m) => m.AreaChartInteractive),
  { ssr: false, loading: ChartLoading },
) as typeof AreaChartType;
const BarChartInteractive = dynamic(
  () => import("./charts/BarChartInteractive").then((m) => m.BarChartInteractive),
  { ssr: false, loading: ChartLoading },
) as typeof BarChartType;
const BreakdownBars = dynamic(
  () => import("./charts/BreakdownBars").then((m) => m.BreakdownBars),
  { ssr: false, loading: ChartLoading },
) as typeof BreakdownBarsType;

// /reports — three tabs over one filter bar. Series come from one server
// action; every chart is a reusable component from ./charts. What a member
// sees follows features/reports/scope.ts (7.11): the administrator the whole
// cabinet, a physician their own activity — no per-physician breakdown, no
// Recepția AI, and of the AI only their own scribe notes.

const TABS = tabKeys(REPORT_TABS);
const TAB_LABELS = REPORT_TABS;

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="grid min-w-0 content-start gap-0.5 border border-border-muted bg-card p-4">
      <span className="font-mono text-[10px] uppercase tracking-[0.04em] text-faint">{label}</span>
      <span className="text-2xl font-bold tabular-nums">{value}</span>
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </div>
  );
}

function ExportLink({ href, label, hint }: { href: string; label: string; hint: string }) {
  return (
    <Hint text={hint}>
      <a href={href} className={nmButtonVariants({ variant: "ghost", size: "sm" })}>
        {label}
      </a>
    </Hint>
  );
}

// What each tab holds: its contextual hint.
const TAB_HINTS: Record<keyof typeof REPORT_TABS, string> = {
  operational: "Programări, canale de programare și Recepția AI",
  clinic: "Consultații, notele scribului și utilizarea AI",
  export: "Descărcați rapoartele lunii, ca Excel sau CSV",
};

const sum = <T,>(rows: T[], k: keyof T) => rows.reduce((a, r) => a + Number(r[k] ?? 0), 0);
const pct = (n: number, d: number) => (d > 0 ? `${Math.round((n / d) * 1000) / 10}%` : "—");

export function ReportsDashboard({
  initial,
  initialFilters,
}: {
  initial: ReportsSeries;
  initialFilters: Filters;
}) {
  const [filters, setFilters] = React.useState<Filters>(initialFilters);
  const [data, setData] = React.useState<ReportsSeries>(initial);
  const [pending, startTransition] = React.useTransition();
  // /reports?tab=… opens a tab (the assistant's navigation, help links).
  const [tab, setTab] = useUrlTab(TABS, "operational");

  const apply = (f: Filters) => {
    setFilters(f);
    startTransition(async () => {
      const next = await getReportsSeries({
        fromIso: f.fromIso,
        toIso: f.toIso,
        physicianId: f.physicianId,
        specialty: f.specialty,
      });
      if (next) setData(next);
    });
  };

  const specialties = [...new Set(data.physicians.map((p) => p.specialty).filter((s): s is string => !!s))].sort();
  const { bucket } = data;
  const range = { fromIso: filters.fromIso, toIso: filters.toIso };

  const scheduling = fillGaps(data.scheduling, bucket, range.fromIso, range.toIso, {
    booked: 0, completed: 0, cancelled: 0, noShow: 0, phone: 0, portal: 0, direct: 0, manual: 0,
  });
  const ai = fillGaps(data.ai, bucket, range.fromIso, range.toIso, {
    assistant: 0, reception: 0, extract: 0, formDraft: 0, classify: 0, scribeDrafts: 0, sttMinutes: 0, ttsChars: 0, tokens: 0,
  });
  const reception = data.reception
    ? fillGaps(data.reception, bucket, range.fromIso, range.toIso, {
        sessions: 0, booked: 0, rescheduled: 0, cancelled: 0, escalated: 0, abandoned: 0,
      })
    : null;

  const visits = sum(scheduling, "booked") + sum(scheduling, "completed");
  const lost = sum(scheduling, "cancelled") + sum(scheduling, "noShow");
  const cabinet = data.aiUsage === "cabinet";
  const scopeNote =
    filters.physicianId || filters.specialty
      ? "Consumul AI este la nivel de cabinet — filtrul pe medic/specialitate nu se aplică aici."
      : undefined;

  return (
    // Filter bar + tab strip stay put; only the charts below scroll. The
    // column owns the height (min-h-0 lets the scroller shrink inside flex).
    <div className="flex min-h-0 flex-1 flex-col gap-6">
      <div className="shrink-0">
        <FilterBar
          value={filters}
          onChange={apply}
          physicians={cabinet ? data.physicians : []}
          specialties={cabinet ? specialties : []}
          busy={pending}
        />
      </div>

      <NMTabs
        value={tab}
        onValueChange={setTab}
        className="min-h-0 flex-1"
      >
        <NMTabsList className="shrink-0">
          {TABS.map((t) => (
            <NMTabsTrigger key={t} value={t} hint={TAB_HINTS[t]}>
              {TAB_LABELS[t]}
            </NMTabsTrigger>
          ))}
        </NMTabsList>

        <div
          className={`min-h-0 min-w-0 flex-1 overflow-y-auto pb-8 transition-opacity ${
            pending ? "opacity-60" : ""
          }`}
        >
          {/* ── Operațional ─────────────────────────────────────────── */}
          <NMTabsContent value="operational" className="grid min-w-0 grid-cols-1 gap-6 pt-6">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Kpi label="Vizite" value={int(visits)} hint="programate + efectuate" />
              <Kpi label="Anulări" value={int(sum(scheduling, "cancelled"))} hint={`${pct(sum(scheduling, "cancelled"), visits + lost)} din total`} />
              <Kpi label="Neprezentări" value={int(sum(scheduling, "noShow"))} hint={`${pct(sum(scheduling, "noShow"), visits + sum(scheduling, "noShow"))} rată`} />
              <Kpi label="Prin recepția AI" value={int(sum(scheduling, "phone"))} hint={`${pct(sum(scheduling, "phone"), visits + lost)} din programări`} />
            </div>
            <AreaChartInteractive
              title="Programări"
              description="Efectuate, programate, anulate și neprezentate, pe perioadă."
              data={scheduling}
              bucket={bucket}
              series={[
                { key: "completed", label: "Efectuate", color: CHART_COLORS.primary },
                { key: "booked", label: "Programate", color: CHART_COLORS.light },
                { key: "cancelled", label: "Anulate", color: CHART_COLORS.pale },
                { key: "noShow", label: "Neprezentări", color: CHART_COLORS.faint },
              ]}
            />
            <BarChartInteractive
              title="Canale de programare"
              description="De unde vin programările: recepția AI la telefon, portalul, recepția din calendar și «Venit direct», pacienții programați pe loc, la sosire."
              data={scheduling}
              bucket={bucket}
              series={[
                { key: "phone", label: "Recepția AI", color: CHART_COLORS.primary },
                { key: "portal", label: "Portal", color: CHART_COLORS.light },
                { key: "direct", label: "Venit direct", color: CHART_COLORS.pale },
                { key: "manual", label: "Manual", color: CHART_COLORS.faint },
              ]}
            />
            {cabinet && (
            <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-2">
              <BreakdownBars
                title="Pe medic"
                description="Vizite și pierderi (anulări + neprezentări). Click pe un medic filtrează."
                items={data.byPhysician}
                valueLabel="Vizite"
                secondaryLabel="Pierdute"
                onSelect={(id) => apply({ ...filters, physicianId: id, specialty: null })}
              />
              <BreakdownBars
                title="Pe specialitate"
                items={data.bySpecialty.map((b) => ({ ...b, label: specialtyLabel(b.key) }))}
                valueLabel="Vizite"
                secondaryLabel="Pierdute"
                onSelect={(s) => apply({ ...filters, specialty: s, physicianId: null })}
              />
            </div>
            )}
            {reception && (
              <>
                <BarChartInteractive
                  title="Recepția AI — apeluri"
                  description="Apelurile preluate de Recepția AI la telefon, pe rezultat."
                  data={reception}
                  bucket={bucket}
                  series={[
                    { key: "sessions", label: "Apeluri", color: CHART_COLORS.strong },
                    { key: "booked", label: "Programate", color: CHART_COLORS.light },
                    { key: "rescheduled", label: "Reprogramate", color: CHART_COLORS.pale },
                    { key: "cancelled", label: "Anulate", color: CHART_COLORS.faint },
                    { key: "escalated", label: "Escaladate", color: CHART_COLORS.pressed },
                  ]}
                />
              </>
            )}
          </NMTabsContent>

          {/* ── Clinic ──────────────────────────────────────────────── */}
          <NMTabsContent value="clinic" className="grid min-w-0 grid-cols-1 gap-6 pt-6">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Kpi label="Consultații efectuate" value={int(sum(scheduling, "completed"))} />
              <Kpi label="Note Scrib AI" value={int(sum(ai, "scribeDrafts"))} hint={`${pct(sum(ai, "scribeDrafts"), sum(scheduling, "completed"))} din consultații`} />
              {cabinet && (
                <>
                  <Kpi label="Întrebări asistent" value={int(sum(ai, "assistant"))} hint="asistentul medicilor, text + voce" />
                  <Kpi label="Recepția AI" value={int(sum(ai, "reception"))} hint="replici la telefon" />
                </>
              )}
            </div>
            <AreaChartInteractive
              title="Consultații vs. note Scrib AI"
              description="Cât din activitatea clinică trece prin scrib."
              data={scheduling.map((s, i) => ({ date: s.date, completed: s.completed, scribe: ai[i]?.scribeDrafts ?? 0 }))}
              bucket={bucket}
              stacked={false}
              series={[
                { key: "completed", label: "Consultații", color: CHART_COLORS.pale },
                { key: "scribe", label: "Note Scrib", color: CHART_COLORS.primary },
              ]}
            />
            {cabinet ? (
              <>
                <BarChartInteractive
                  title="Utilizare AI pe activități"
                  description={scopeNote ?? "Fiecare apel AI, pe tip de activitate."}
                  data={ai}
                  bucket={bucket}
                  series={[
                    { key: "scribeDrafts", label: "Scrib", color: CHART_COLORS.primary },
                    { key: "assistant", label: "Asistent", color: CHART_COLORS.strong },
                    { key: "reception", label: "Recepția AI", color: CHART_COLORS.pressed },
                    { key: "extract", label: "Extracție", color: CHART_COLORS.light },
                    { key: "formDraft", label: "Formulare", color: CHART_COLORS.pale },
                    { key: "classify", label: "Triaj", color: CHART_COLORS.faint },
                  ]}
                />
                <div className="grid gap-6 lg:grid-cols-2">
                  <AreaChartInteractive
                    title="Voce"
                    description="Minute de audio transcrise (STT)."
                    data={ai}
                    bucket={bucket}
                    series={[{ key: "sttMinutes", label: "Minute STT", color: CHART_COLORS.primary }]}
                  />
                  <AreaChartInteractive
                    title="Tokeni AI"
                    description="Consum total de tokeni (intrare + ieșire)."
                    data={ai}
                    bucket={bucket}
                    valueFormatter={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))}
                    series={[{ key: "tokens", label: "Tokeni", color: CHART_COLORS.strong }]}
                  />
                </div>
              </>
            ) : (
              <p className="max-w-prose text-sm text-muted-foreground">
                Consumul AI se înregistrează pe cabinet, nu pe medic, așa că îl vede administratorul cabinetului.
                Aici vedeți notele Scrib AI ale consultațiilor dumneavoastră.
              </p>
            )}
          </NMTabsContent>

          {/* ── Export ──────────────────────────────────────────────── */}
          <NMTabsContent value="export" className="grid min-w-0 grid-cols-1 gap-6 pt-6">
            <p className="max-w-prose text-sm text-muted-foreground">
              {cabinet
                ? "Exporturile acoperă luna curentă. Datele clinice sunt doar ale medicului care exportă."
                : "Exporturile acoperă luna curentă și doar activitatea dumneavoastră."}
            </p>
            <section className="grid gap-3">
              <h3 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">Operațional</h3>
              <div className="flex flex-wrap gap-2">
                <ExportLink href="/reports/export/scheduling" label="Programări (xlsx)" hint="Programările lunii: total, neprezentări, anulări și canale" />
                <ExportLink href="/reports/export/utilization" label="Utilizare (xlsx)" hint="Programări și ore programate, pe fiecare medic" />
                {data.canExportTeamActivity && <ExportLink href="/reports/export/team-activity" label="Activitate echipă (csv)" hint="Ce a făcut fiecare membru al echipei în aplicație" />}
              </div>
            </section>
            <section className="grid gap-3">
              <h3 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">Clinic</h3>
              <div className="flex flex-wrap gap-2">
                <ExportLink href="/reports/export/clinical-activity" label="Activitate (xlsx)" hint="Consultații, note confirmate și timpul de documentare" />
                <ExportLink href="/reports/export/extraction-quality" label="Calitate AI (xlsx)" hint="Cât au fost corectate schițele scribului" />
                <ExportLink href="/reports/export/recall" label="Recall (xlsx)" hint="Pacienții fără vizită recentă, de rechemat" />
                <ExportLink href="/reports/export/prescriptions" label="Rețete (xlsx)" hint="Rețetele emise, cu medicamentele fiecăreia" />
              </div>
            </section>
            {(data.canExportAccessLog || data.canExportConsents) && (
              <section className="grid gap-3">
                <h3 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">Conformitate & audit</h3>
                <div className="flex flex-wrap gap-2">
                  {data.canExportAccessLog && <ExportLink href="/reports/export/access-log" label="Jurnal de acces (csv)" hint="Cine a accesat date și când; fără identitatea pacienților" />}
                  {data.canExportConsents && <ExportLink href="/reports/export/consents" label="Consimțăminte (xlsx)" hint="Consimțămintele pacienților, cu datele acordării și revocării" />}
                </div>
              </section>
            )}
          </NMTabsContent>
        </div>
      </NMTabs>
    </div>
  );
}

