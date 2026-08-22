// Brand indigo and its derivatives for charts. Order = visual priority:
// the first series gets the primary, later ones step lighter/darker so a
// stacked chart stays readable in both themes.
export const CHART_COLORS = {
  primary: "#4a6af6",
  strong: "#3d55d8",
  pressed: "#3448b8",
  light: "#8fa3fa",
  pale: "#c9d3fd",
  ink: "var(--foreground)",
  muted: "var(--muted-foreground)",
  faint: "#9e9e9e",
} as const;

export const SERIES_PALETTE = [
  CHART_COLORS.primary,
  CHART_COLORS.light,
  CHART_COLORS.pressed,
  CHART_COLORS.pale,
  CHART_COLORS.faint,
  CHART_COLORS.strong,
] as const;
