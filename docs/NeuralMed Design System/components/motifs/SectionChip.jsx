import React from "react";

/**
 * NeuralMed numbered section chip — the "01 INTRO" motif:
 * accent square with white mono number + warm-gray label chip.
 */
export function SectionChip({ number = "01", label = "Intro", tone = "accent", style, ...rest }) {
  const tones = {
    accent: "var(--brand-primary)",
    teal: "var(--brand-secondary)",
    dark: "var(--ink)",
  };
  return (
    <div style={{ display: "inline-flex", ...style }} {...rest}>
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          minWidth: "28px",
          height: "28px",
          background: tones[tone] || tones.accent,
          color: "var(--white)",
          fontFamily: "var(--font-mono)",
          fontSize: "12px",
          fontWeight: 500,
        }}
      >
        {number}
      </span>
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          height: "28px",
          padding: "0 12px",
          background: "rgba(207, 206, 204, 0.5)",
          color: "var(--text-primary)",
          fontFamily: "var(--font-mono)",
          fontSize: "12px",
          fontWeight: 500,
          letterSpacing: "var(--tracking-label)",
          textTransform: "uppercase",
        }}
      >
        {label}
      </span>
    </div>
  );
}
