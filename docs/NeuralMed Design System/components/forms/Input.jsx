import React, { useState } from "react";

/**
 * NeuralMed text input. White field, 1px ink border, zero radius,
 * mono type; focus swaps border to the brand primary.
 */
export function Input({
  label,
  hint,
  error,
  block = false,
  style,
  inputStyle,
  ...rest
}) {
  const [focus, setFocus] = useState(false);

  const borderColor = error ? "var(--danger)" : focus ? "var(--brand-primary)" : "var(--border)";

  return (
    <label style={{ display: block ? "flex" : "inline-flex", flexDirection: "column", gap: "8px", width: block ? "100%" : undefined, ...style }}>
      {label && (
        <span style={{ fontFamily: "var(--font-mono)", fontSize: "12px", letterSpacing: "var(--tracking-label)", textTransform: "uppercase", color: "var(--text-muted)" }}>
          {label}
        </span>
      )}
      <input
        style={{
          fontFamily: "var(--font-mono)",
          fontSize: "14px",
          letterSpacing: "var(--tracking-label)",
          color: "var(--text-primary)",
          background: "var(--white)",
          border: `1px solid ${borderColor}`,
          borderRadius: 0,
          padding: "12px",
          outline: "none",
          width: block ? "100%" : undefined,
          boxSizing: "border-box",
          transition: "border-color var(--duration-fast) var(--ease-enter)",
          ...inputStyle,
        }}
        onFocus={(e) => { setFocus(true); rest.onFocus && rest.onFocus(e); }}
        onBlur={(e) => { setFocus(false); rest.onBlur && rest.onBlur(e); }}
        {...rest}
      />
      {(error || hint) && (
        <span style={{ fontFamily: "var(--font-mono)", fontSize: "12px", letterSpacing: "var(--tracking-label)", textTransform: "uppercase", color: error ? "var(--danger)" : "var(--text-faint)" }}>
          {error || hint}
        </span>
      )}
    </label>
  );
}
