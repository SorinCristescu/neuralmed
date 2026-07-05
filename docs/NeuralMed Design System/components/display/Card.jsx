import React from "react";

/**
 * NeuralMed card/panel. Flat: separation from a 1px border, never a shadow.
 */
export function Card({ variant = "surface", padding = 16, children, style, ...rest }) {
  const variants = {
    surface: { background: "var(--bg-2)", border: "1px solid var(--border)", color: "var(--text-primary)" },
    outline: { background: "var(--white)", border: "1px solid var(--border)", color: "var(--text-primary)" },
    plain:   { background: "var(--bg-2)", border: "1px solid transparent", color: "var(--text-primary)" },
    dark:    { background: "var(--ink)", border: "1px solid var(--ink)", color: "var(--white)" },
  };
  const v = variants[variant] || variants.surface;
  return (
    <div style={{ borderRadius: 0, boxSizing: "border-box", padding: `${padding}px`, ...v, ...style }} {...rest}>
      {children}
    </div>
  );
}
