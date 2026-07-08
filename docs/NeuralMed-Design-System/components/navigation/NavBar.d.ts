/** NeuralMed top nav — logo left, mono uppercase links, boxed CTA + ink burger right. */
export interface NavBarProps {
  /** Wordmark image path; falls back to mono-uppercase brand text. */
  logoSrc?: string;
  brand?: string;
  links?: { label: string; href?: string; active?: boolean }[];
  ctaLabel?: string;
  onCta?: () => void;
  /** 1px ink bottom hairline. */
  bordered?: boolean;
  style?: React.CSSProperties;
}
