import React from "react";
import { Button } from "../forms/Button.jsx";

/**
 * NeuralMed dialog — warm-gray panel with ink border on a 60% scrim.
 * Flat: no shadow, no blur, no radius.
 */
export function Dialog({
  open = false,
  title,
  children,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  onConfirm,
  onClose,
  danger = false,
  style,
}) {
  if (!open) return null;
  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "var(--scrim)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 10,
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "var(--bg-2)",
          border: "1px solid var(--border)",
          borderRadius: 0,
          padding: "24px",
          maxWidth: "480px",
          width: "90vw",
          boxSizing: "border-box",
          ...style,
        }}
      >
        {title && (
          <h2 style={{ fontFamily: "var(--font-display)", fontSize: "20px", fontWeight: 700, margin: "0 0 12px" }}>{title}</h2>
        )}
        <div style={{ fontFamily: "var(--font-mono)", fontSize: "14px", lineHeight: 1.5, color: "var(--text-muted)", marginBottom: "24px" }}>
          {children}
        </div>
        <div style={{ display: "flex", gap: "8px", justifyContent: "flex-end" }}>
          <Button variant="ghost" onClick={onClose}>{cancelLabel}</Button>
          <Button variant={danger ? "danger" : "primary"} onClick={onConfirm}>{confirmLabel}</Button>
        </div>
      </div>
    </div>
  );
}
