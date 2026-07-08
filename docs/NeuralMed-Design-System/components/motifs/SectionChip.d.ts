/** Numbered section chip ("01 INTRO") — opens every page section. */
export interface SectionChipProps {
  /** Two-digit mono number, e.g. "01". */
  number?: string;
  /** Uppercase section label, e.g. "Intro". */
  label?: string;
  /** Number-square color: accent indigo (default), teal, or ink. */
  tone?: "accent" | "teal" | "dark";
  style?: React.CSSProperties;
}
