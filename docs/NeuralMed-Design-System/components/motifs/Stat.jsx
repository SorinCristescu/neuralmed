import React from "react";

/**
 * NeuralMed stat/callout — corner-bracket motif: a 2px accent
 * L-bracket at top-left over mono uppercase text, optionally with
 * a large Inter numeral.
 */
export function Stat({ value, label, tone = "accent", onDark = false, style, ...rest }) {
  const bracketColor = tone === "teal" ? "var(--brand-secondary)" : tone === "danger" ? "var(--danger)" : "var(--brand-primary)";
  return (
    <div style={{ position: "relative", paddingTop: "12px", paddingLeft: "12px", display: "inline-block", ...style }} {...rest}>
      <span
        aria-hidden="true"
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: "10px",
          height: "10px",
          borderTop: `2px solid ${bracketColor}`,
          borderLeft: `2px solid ${bracketColor}`,
        }}
      ></span>
      {value && (
        <div
          style={{
            fontFamily: "var(--font-display)",
            fontSize: "48px",
            fontWeight: 600,
            letterSpacing: "-0.02em",
            lineHeight: 1,
            color: onDark ? "var(--white)" : "var(--text-primary)",
            marginBottom: label ? "8px" : 0,
          }}
        >
          {value}
        </div>
      )}
      {label && (
        <div
          style={{
            fontFamily: "var(--font-mono)",
            fontSize: "14px",
            fontWeight: 500,
            letterSpacing: "var(--tracking-label)",
            textTransform: "uppercase",
            lineHeight: 1.4,
            maxWidth: "220px",
            color: onDark ? "var(--white)" : "var(--text-primary)",
          }}
        >
          {label}
        </div>
      )}
    </div>
  );
}
