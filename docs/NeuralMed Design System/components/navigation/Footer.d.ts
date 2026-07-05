/** NeuralMed footer — dark ink block with mono uppercase link columns and hairline bottom bar. */
export interface FooterProps {
  brand?: string;
  /** Short mono tagline under the brand. */
  tagline?: string;
  columns?: { title: string; links: { label: string; href?: string }[] }[];
  /** Bottom-bar legal/meta line. */
  note?: string;
  style?: React.CSSProperties;
}
