"use client";

import * as React from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { cn } from "@/lib/utils";
import { ChartCard, Empty } from "./ChartCard";
import { SERIES_PALETTE } from "./palette";
import { tickLabel, tooltipLabel, type Bucket } from "./format";
import type { Series } from "./AreaChartInteractive";
import { Hint } from "@/components/ui/hint";

// shadcn "Bar Chart – Interactive", generic: header buttons show each
// series' total and switch the bars to that series.
export function BarChartInteractive<T extends { date: string }>({
  title,
  description,
  data,
  series,
  bucket,
  valueFormatter,
  height = "h-64",
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  data: T[];
  series: Series<T>[];
  bucket: Bucket;
  valueFormatter?: (v: number) => string;
  height?: string;
}) {
  const [active, setActive] = React.useState<string>(series[0]?.key ?? "");
  const config = Object.fromEntries(
    series.map((s, i) => [s.key, { label: s.label, color: s.color ?? SERIES_PALETTE[i % SERIES_PALETTE.length] }]),
  ) satisfies ChartConfig;
  const totals = Object.fromEntries(
    series.map((s) => [s.key, data.reduce((acc, d) => acc + Number(d[s.key] ?? 0), 0)]),
  );
  const fmt = valueFormatter ?? ((v: number) => v.toLocaleString("ro-RO"));
  const hasData = series.some((s) => totals[s.key] > 0);

  return (
    <ChartCard
      title={title}
      description={description}
      header={
        <div className="flex overflow-x-auto border-t border-border-muted sm:border-t-0 sm:border-l">
          {series.map((s) => (
            <Hint key={s.key} text={`Arătați în grafic: ${s.label}`} side="bottom">
              <button
                type="button"
                data-active={active === s.key}
                onClick={() => setActive(s.key)}
                className={cn(
                  "flex min-w-28 flex-1 cursor-pointer flex-col justify-center gap-1 border-r border-border-muted px-5 py-4 text-left transition-colors last:border-r-0 hover:bg-muted",
                  "data-[active=true]:bg-muted",
                )}
              >
                <span className="font-mono text-[10px] uppercase tracking-[0.04em] text-muted-foreground">
                  {s.label}
                </span>
                <span className="text-lg leading-none font-bold tabular-nums sm:text-2xl">
                  {fmt(totals[s.key])}
                </span>
              </button>
            </Hint>
          ))}
        </div>
      }
    >
      {!hasData ? (
        <Empty />
      ) : (
        <ChartContainer config={config} className={`aspect-auto w-full ${height}`}>
          <BarChart data={data} margin={{ left: 4, right: 8, top: 8 }}>
            <CartesianGrid vertical={false} strokeDasharray="3 3" />
            <XAxis
              dataKey="date"
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              minTickGap={28}
              tickFormatter={(v: string) => tickLabel(v, bucket)}
            />
            <YAxis
              tickLine={false}
              axisLine={false}
              width={valueFormatter ? 72 : 36}
              tickFormatter={(v: number) => fmt(v)}
            />
            <ChartTooltip
              cursor={{ fill: "var(--muted)" }}
              content={
                <ChartTooltipContent
                  className="w-40"
                  nameKey={active}
                  labelFormatter={(_, p) => tooltipLabel(String(p[0]?.payload?.date ?? ""), bucket)}
                  formatter={(value) => (
                    <div className="flex w-full items-center justify-between gap-3">
                      <span className="text-muted-foreground">{config[active]?.label}</span>
                      <span className="font-medium tabular-nums">{fmt(Number(value))}</span>
                    </div>
                  )}
                />
              }
            />
            <Bar key={active} dataKey={active} fill={`var(--color-${active})`} isAnimationActive animationDuration={500} />
          </BarChart>
        </ChartContainer>
      )}
    </ChartCard>
  );
}
