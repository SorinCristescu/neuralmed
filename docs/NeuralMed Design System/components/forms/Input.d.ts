/** NeuralMed text input — white field, ink border, mono type, primary focus border. */
export interface InputProps {
  /** Mono uppercase caption above the field. */
  label?: string;
  /** Muted helper line below. */
  hint?: string;
  /** Error message; also turns the border danger-orange. */
  error?: string;
  /** Stretch to container width. */
  block?: boolean;
  placeholder?: string;
  value?: string;
  type?: string;
  onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  style?: React.CSSProperties;
  inputStyle?: React.CSSProperties;
}
