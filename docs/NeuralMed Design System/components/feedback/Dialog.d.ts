/** NeuralMed dialog — flat warm-gray panel, ink border, 60% scrim; no shadow/blur/radius. */
export interface DialogProps {
  open?: boolean;
  title?: string;
  children?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm?: () => void;
  onClose?: () => void;
  /** Destructive confirm (orange). */
  danger?: boolean;
  style?: React.CSSProperties;
}
