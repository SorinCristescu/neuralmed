/**
 * NeuralMed button — mono uppercase, square corners, single accent.
 * @startingPoint section="Components" subtitle="Primary, dark, light, ghost and full-width bar buttons" viewport="700x260"
 */
export interface ButtonProps {
  /** Visual style. primary = indigo CTA; dark = ink bar; light = white bar (on dark/surface); ghost = 1px outline; danger = destructive. */
  variant?: "primary" | "dark" | "light" | "ghost" | "danger";
  /** sm 8×16 / md 12×20 / bar = full-width flush grid bar (20px pad). */
  size?: "sm" | "md" | "bar";
  /** Reveal a "→" prefix on hover, as on source CTAs. */
  arrow?: boolean;
  /** Stretch to container width. */
  block?: boolean;
  /** Disabled uses muted colors, never opacity. */
  disabled?: boolean;
  children?: React.ReactNode;
  style?: React.CSSProperties;
  onClick?: (e: React.MouseEvent) => void;
}
