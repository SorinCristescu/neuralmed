"use client";

import * as React from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { ChartCard, Empty } from "./ChartCard";
import { CHART_COLORS } from "./palette";

// Horizontal ranked bars for a categorical breakdown (per doctor, per
// specialty): primary value + a lighter secondary (e.g. lost visits).
export function BreakdownBars({
  title,
  description,
  items,
  valueLabel,
  secondaryLabel,
  onSelect,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  items: { key: string; label: string; value: number; secondary?: number }[];
  valueLabel: string;
  secondaryLabel?: string;
  onSelect?: (key: string) => void;
}) {
  const config = {
    value: { label: valueLabel, color: CHART_COLORS.primary },
    secondary: { label: secondaryLabel ?? "", color: CHART_COLORS.pale },
  } satisfies ChartConfig;
  const data = items.filter((i) => i.value > 0 || (i.secondary ?? 0) > 0);
  const height = Math.max(160, data.length * 34 + 48);

  return (
    <ChartCard title={title} description={description}>
      {data.length === 0 ? (
        <Empty />
      ) : (
        <ChartContainer config={config} className="aspect-auto w-full" style={{ height }}>
          <BarChart
            data={data}
            layout="vertical"
            margin={{ left: 8, right: 16 }}
            barCategoryGap={8}
            onClick={(s) => {
              const label = s?.activeLabel;
              const hit = data.find((d) => d.label === label);
              if (hit && onSelect) onSelect(hit.key);
            }}
          >
            <CartesianGrid horizontal={false} strokeDasharray="3 3" />
            <YAxis dataKey="label" type="category" tickLine={false} axisLine={false} width={140} />
            <XAxis type="number" tickLine={false} axisLine={false} allowDecimals={false} />
            <ChartTooltip cursor={{ fill: "var(--muted)" }} content={<ChartTooltipContent indicator="dot" />} />
            <Bar dataKey="value" stackId="a" fill="var(--color-value)" className={onSelect ? "cursor-pointer" : undefined} />
            {secondaryLabel && <Bar dataKey="secondary" stackId="a" fill="var(--color-secondary)" />}
            <ChartLegend content={<ChartLegendContent />} />
          </BarChart>
        </ChartContainer>
      )}
    </ChartCard>
  );
}
