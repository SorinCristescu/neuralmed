/** NeuralMed card — flat panel, 1px ink border, zero radius, no shadow. */
export interface CardProps {
  /** surface (warm gray) | outline (white) | plain (gray, borderless) | dark (ink). */
  variant?: "surface" | "outline" | "plain" | "dark";
  /** Padding in px; default 16, use 24 for dialogs/feature cards. */
  padding?: number;
  children?: React.ReactNode;
  style?: React.CSSProperties;
}
