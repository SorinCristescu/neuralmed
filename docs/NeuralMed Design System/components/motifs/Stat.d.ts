/** Corner-bracket stat/callout — accent L-bracket over mono uppercase text, optional big numeral. */
export interface StatProps {
  /** Large Inter numeral, e.g. "50%" — omit for label-only callouts. */
  value?: string;
  /** Mono uppercase caption, e.g. "Cut admin time by up to 50%". */
  label?: string;
  /** Bracket color. */
  tone?: "accent" | "teal" | "danger";
  /** Invert text for dark sections. */
  onDark?: boolean;
  style?: React.CSSProperties;
}
