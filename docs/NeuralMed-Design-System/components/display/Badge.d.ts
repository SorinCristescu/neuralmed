/** NeuralMed badge — square chip, mono uppercase, flat tint. */
export interface BadgeProps {
  /** neutral (warm gray) | accent (indigo) | success (teal, "confirmed") | danger (orange) | dark | outline. */
  tone?: "neutral" | "accent" | "success" | "danger" | "dark" | "outline";
  children?: React.ReactNode;
  style?: React.CSSProperties;
}
