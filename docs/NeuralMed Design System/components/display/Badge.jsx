import React from "react";

/**
 * NeuralMed badge/chip. Square, mono uppercase 12px, flat tint.
 */
export function Badge({ tone = "neutral", children, style, ...rest }) {
  const tones = {
    neutral: { bg: "var(--bg-2)", color: "var(--text-muted)" },
    accent:  { bg: "var(--brand-primary-soft)", color: "var(--brand-primary-strong)" },
    success: { bg: "var(--success-soft)", color: "var(--brand-secondary-strong)" },
    danger:  { bg: "var(--danger-soft)", color: "var(--danger)" },
    dark:    { bg: "var(--ink)", color: "var(--white)" },
    outline: { bg: "transparent", color: "var(--text-primary)", border: "1px solid var(--border)" },
  };
  const t = tones[tone] || tones.neutral;
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "6px",
        padding: "4px 8px",
        borderRadius: 0,
        fontFamily: "var(--font-mono)",
        fontSize: "12px",
        fontWeight: 500,
        letterSpacing: "var(--tracking-label)",
        textTransform: "uppercase",
        background: t.bg,
        color: t.color,
        border: t.border || "1px solid transparent",
        ...style,
      }}
      {...rest}
    >
      {children}
    </span>
  );
}
