/** NeuralMed table — mono, uppercase muted headers, border-separated rows (no zebra). */
export interface TableProps {
  /** Column definitions. */
  columns?: { key: string; label: string; align?: "left" | "right" | "center" }[];
  /** Row objects keyed by column key; values may be ReactNodes (e.g. a Badge). */
  rows?: Record<string, React.ReactNode>[];
  /** 8px row padding instead of 12px. */
  dense?: boolean;
  /** Invert inks for dark sections. */
  onDark?: boolean;
  style?: React.CSSProperties;
}
