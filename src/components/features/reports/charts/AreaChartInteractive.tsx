"use client";

import * as React from "react";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";

import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { ChartCard, Empty } from "./ChartCard";
import { SERIES_PALETTE } from "./palette";
import { tickLabel, tooltipLabel, type Bucket } from "./format";

// shadcn "Area Chart – Interactive", made generic: any row shape, any
// number of series, stacked or overlaid, gradient fills in brand indigo.
// The period selector lives in the page filter bar (shared by all charts),
// not in each card.

export type Series<T> = { key: keyof T & string; label: string; color?: string };

export function AreaChartInteractive<T extends { date: string }>({
  title,
  description,
  data,
  series,
  bucket,
  stacked = true,
  valueFormatter,
  height = "h-64",
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  data: T[];
  series: Series<T>[];
  bucket: Bucket;
  stacked?: boolean;
  valueFormatter?: (v: number) => string;
  height?: string;
}) {
  const id = React.useId().replace(/:/g, "");
  const config = Object.fromEntries(
    series.map((s, i) => [s.key, { label: s.label, color: s.color ?? SERIES_PALETTE[i % SERIES_PALETTE.length] }]),
  ) satisfies ChartConfig;
  const hasData = data.some((d) => series.some((s) => Number(d[s.key]) > 0));

  return (
    <ChartCard title={title} description={description}>
      {!hasData ? (
        <Empty />
      ) : (
        <ChartContainer config={config} className={`aspect-auto w-full ${height}`}>
          <AreaChart data={data} margin={{ left: 4, right: 8, top: 8 }}>
            <defs>
              {series.map((s) => (
                <linearGradient key={s.key} id={`fill-${id}-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={`var(--color-${s.key})`} stopOpacity={0.8} />
                  <stop offset="95%" stopColor={`var(--color-${s.key})`} stopOpacity={0.08} />
                </linearGradient>
              ))}
            </defs>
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
              tickFormatter={(v: number) => (valueFormatter ? valueFormatter(v) : String(v))}
            />
            <ChartTooltip
              cursor={{ stroke: "var(--primary)", strokeDasharray: "3 3" }}
              content={
                <ChartTooltipContent
                  indicator="dot"
                  labelFormatter={(_, p) => tooltipLabel(String(p[0]?.payload?.date ?? ""), bucket)}
                  formatter={
                    valueFormatter
                      ? (value, name, item) => (
                          <div className="flex w-full items-center justify-between gap-3">
                            <span className="flex items-center gap-2 text-muted-foreground">
                              <span className="h-2.5 w-2.5" style={{ background: item.color }} />
                              {config[String(name)]?.label ?? name}
                            </span>
                            <span className="font-medium tabular-nums">{valueFormatter(Number(value))}</span>
                          </div>
                        )
                      : undefined
                  }
                />
              }
            />
            {series.map((s) => (
              <Area
                key={s.key}
                dataKey={s.key as string}
                type="monotone"
                fill={`url(#fill-${id}-${s.key})`}
                stroke={`var(--color-${s.key})`}
                strokeWidth={1.5}
                stackId={stacked ? "a" : undefined}
                isAnimationActive
                animationDuration={600}
              />
            ))}
            <ChartLegend content={<ChartLegendContent />} />
          </AreaChart>
        </ChartContainer>
      )}
    </ChartCard>
  );
}
