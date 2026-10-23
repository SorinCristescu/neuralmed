"use client";

import * as React from "react";

import {
  NMTabs,
  NMTabsContent,
  NMTabsList,
  NMTabsTrigger,
} from "@/components/nm/tabs";
import { getReportsSeries, type ReportsSeries } from "@/features/reports/server/actions";
import { REPORT_TABS, tabKeys } from "@/lib/nav/tabs";
import { useUrlTab } from "@/lib/url-tab";
import { FilterBar, type Filters } from "./FilterBar";
import dynamic from "next/dynamic";

import { fillGaps, int, ron } from "./charts/format";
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

// /reports — four tabs over one filter bar. Series come from one server
// action; every chart is a reusable component from ./charts.

const TABS = tabKeys(REPORT_TABS);
const TAB_LABELS = REPORT_TABS;

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="grid gap-0.5 border border-border-muted bg-card p-4">
      <span className="font-mono text-[10px] uppercase tracking-[0.04em] text-faint">{label}</span>
      <span className="text-2xl font-bold tabular-nums">{value}</span>
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </div>
  );
}

function ExportLink({ href, label }: { href: string; label: string }) {
  return (
    <a href={href} className="border border-border px-3 py-1.5 text-xs font-medium transition-colors hover:bg-primary hover:text-white">
      {label}
    </a>
  );
}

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
    booked: 0, completed: 0, cancelled: 0, noShow: 0, whatsapp: 0, phone: 0, portal: 0, direct: 0, manual: 0,
  });
  const ai = fillGaps(data.ai, bucket, range.fromIso, range.toIso, {
    chat: 0, extract: 0, formDraft: 0, classify: 0, scribeDrafts: 0, sttMinutes: 0, ttsChars: 0, tokens: 0,
  });
  const reception = data.reception
    ? fillGaps(data.reception, bucket, range.fromIso, range.toIso, {
        whatsapp: 0, voice: 0, booked: 0, rescheduled: 0, cancelled: 0, escalated: 0, abandoned: 0,
      })
    : null;
  const revenue = data.revenue
    ? fillGaps(data.revenue, bucket, range.fromIso, range.toIso, { issuedCents: 0, paidCents: 0, invoices: 0 })
    : null;

  const visits = sum(scheduling, "booked") + sum(scheduling, "completed");
  const lost = sum(scheduling, "cancelled") + sum(scheduling, "noShow");
  const scopeNote =
    filters.physicianId || filters.specialty
      ? "Consumul AI este la nivel de cabinet — filtrul pe medic/specialitate nu se aplică aici."
      : undefined;

  return (
    // Filter bar + tab strip stay put; only the charts below scroll. The
    // column owns the height (min-h-0 lets the scroller shrink inside flex).
    <div className="flex min-h-0 flex-1 flex-col gap-6">
      <div className="shrink-0">
        <FilterBar value={filters} onChange={apply} physicians={data.physicians} specialties={specialties} busy={pending} />
      </div>

      <NMTabs
        value={tab}
        onValueChange={setTab}
        className="min-h-0 flex-1"
      >
        <NMTabsList className="shrink-0">
          {TABS.map((t) => (
            <NMTabsTrigger key={t} value={t}>{TAB_LABELS[t]}</NMTabsTrigger>
          ))}
        </NMTabsList>

        <div
          className={`min-h-0 flex-1 overflow-y-auto pb-8 transition-opacity ${
            pending ? "opacity-60" : ""
          }`}
        >
          {/* ── Operațional ─────────────────────────────────────────── */}
          <NMTabsContent value="operational" className="grid gap-6 pt-6">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Kpi label="Vizite" value={int(visits)} hint="programate + efectuate" />
              <Kpi label="Anulări" value={int(sum(scheduling, "cancelled"))} hint={`${pct(sum(scheduling, "cancelled"), visits + lost)} din total`} />
              <Kpi label="Neprezentări" value={int(sum(scheduling, "noShow"))} hint={`${pct(sum(scheduling, "noShow"), visits + sum(scheduling, "noShow"))} rată`} />
              <Kpi label="Prin recepția AI" value={int(sum(scheduling, "whatsapp") + sum(scheduling, "phone"))} hint={`${pct(sum(scheduling, "whatsapp") + sum(scheduling, "phone"), visits + lost)} din programări`} />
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
              description="De unde vin programările: WhatsApp și telefon sunt recepția AI, «Venit direct» sunt pacienții programați pe loc, la sosire."
              data={scheduling}
              bucket={bucket}
              series={[
                { key: "whatsapp", label: "WhatsApp", color: CHART_COLORS.primary },
                { key: "phone", label: "Telefon", color: CHART_COLORS.strong },
                { key: "portal", label: "Portal", color: CHART_COLORS.light },
                { key: "direct", label: "Venit direct", color: CHART_COLORS.pale },
                { key: "manual", label: "Manual", color: CHART_COLORS.faint },
              ]}
            />
            <div className="grid gap-6 lg:grid-cols-2">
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
                items={data.bySpecialty}
                valueLabel="Vizite"
                secondaryLabel="Pierdute"
                onSelect={(s) => apply({ ...filters, specialty: s, physicianId: null })}
              />
            </div>
            {reception && (
              <>
                <BarChartInteractive
                  title="Recepția AI — conversații"
                  description="Sesiuni preluate de asistent, pe canal și pe rezultat."
                  data={reception}
                  bucket={bucket}
                  series={[
                    { key: "whatsapp", label: "WhatsApp", color: CHART_COLORS.primary },
                    { key: "voice", label: "Apeluri", color: CHART_COLORS.strong },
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
          <NMTabsContent value="clinic" className="grid gap-6 pt-6">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Kpi label="Consultații efectuate" value={int(sum(scheduling, "completed"))} />
              <Kpi label="Note Scrib AI" value={int(sum(ai, "scribeDrafts"))} hint={`${pct(sum(ai, "scribeDrafts"), sum(scheduling, "completed"))} din consultații`} />
              <Kpi label="Documente extrase" value={int(sum(ai, "extract"))} hint="analize, scrisori, PDF-uri" />
              <Kpi label="Întrebări asistent" value={int(sum(ai, "chat"))} hint="text + voce" />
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
            <BarChartInteractive
              title="Utilizare AI pe activități"
              description={scopeNote ?? "Fiecare apel AI, pe tip de activitate."}
              data={ai}
              bucket={bucket}
              series={[
                { key: "scribeDrafts", label: "Scrib", color: CHART_COLORS.primary },
                { key: "chat", label: "Asistent", color: CHART_COLORS.strong },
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
          </NMTabsContent>

          {/* ── Financiar ───────────────────────────────────────────── */}
          <NMTabsContent value="financiar" className="grid gap-6 pt-6">
            {revenue ? (
              <>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Kpi label="Emis" value={ron(sum(revenue, "issuedCents"))} />
                  <Kpi label="Încasat" value={ron(sum(revenue, "paidCents"))} hint={`${pct(sum(revenue, "paidCents"), sum(revenue, "issuedCents"))} din emis`} />
                  <Kpi label="De încasat" value={ron(sum(revenue, "issuedCents") - sum(revenue, "paidCents"))} />
                  <Kpi label="Facturi" value={int(sum(revenue, "invoices"))} hint={sum(revenue, "invoices") > 0 ? `${ron(Math.round(sum(revenue, "issuedCents") / sum(revenue, "invoices")))} / factură` : undefined} />
                </div>
                <AreaChartInteractive
                  title="Venituri"
                  description="Emis vs. încasat, pe perioadă."
                  data={revenue}
                  bucket={bucket}
                  stacked={false}
                  valueFormatter={ron}
                  series={[
                    { key: "issuedCents", label: "Emis", color: CHART_COLORS.pale },
                    { key: "paidCents", label: "Încasat", color: CHART_COLORS.primary },
                  ]}
                />
                <BarChartInteractive
                  title="Facturi"
                  description="Număr de facturi emise și valoarea lor."
                  data={revenue}
                  bucket={bucket}
                  series={[
                    { key: "invoices", label: "Facturi", color: CHART_COLORS.primary },
                    { key: "issuedCents", label: "Valoare", color: CHART_COLORS.light },
                  ]}
                  valueFormatter={(v) => (v > 9999 ? ron(v) : int(v))}
                />
              </>
            ) : (
              <p className="text-sm text-muted-foreground">Rapoartele financiare sunt disponibile administratorilor și medicilor.</p>
            )}
          </NMTabsContent>

          {/* ── Export ──────────────────────────────────────────────── */}
          <NMTabsContent value="export" className="grid gap-6 pt-6">
            <p className="text-sm text-muted-foreground">
              Exporturile acoperă luna curentă. Datele clinice sunt doar ale medicului care exportă.
            </p>
            <section className="grid gap-3">
              <h3 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">Operațional</h3>
              <div className="flex flex-wrap gap-2">
                <ExportLink href="/reports/export/scheduling" label="Programări (xlsx)" />
                <ExportLink href="/reports/export/utilization" label="Utilizare (xlsx)" />
                {data.canExportTeamActivity && <ExportLink href="/reports/export/team-activity" label="Activitate echipă (csv)" />}
              </div>
            </section>
            <section className="grid gap-3">
              <h3 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">Clinic</h3>
              <div className="flex flex-wrap gap-2">
                <ExportLink href="/reports/export/clinical-activity" label="Activitate (xlsx)" />
                <ExportLink href="/reports/export/extraction-quality" label="Calitate AI (xlsx)" />
                <ExportLink href="/reports/export/recall" label="Recall (xlsx)" />
                <ExportLink href="/reports/export/prescriptions" label="Rețete (xlsx)" />
              </div>
            </section>
            {revenue && (
              <section className="grid gap-3">
                <h3 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">Financiar</h3>
                <div className="flex flex-wrap gap-2">
                  <ExportLink href="/reports/export/revenue" label="Venituri (xlsx)" />
                  <ExportLink href="/reports/export/collections" label="Încasări (xlsx)" />
                </div>
              </section>
            )}
            {(data.canExportAccessLog || data.canExportConsents) && (
              <section className="grid gap-3">
                <h3 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">Conformitate & audit</h3>
                <div className="flex flex-wrap gap-2">
                  {data.canExportAccessLog && <ExportLink href="/reports/export/access-log" label="Jurnal de acces (csv)" />}
                  {data.canExportConsents && <ExportLink href="/reports/export/consents" label="Consimțăminte (xlsx)" />}
                </div>
              </section>
            )}
          </NMTabsContent>
        </div>
      </NMTabs>
    </div>
  );
}

