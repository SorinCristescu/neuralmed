import React, { useState } from "react";

/**
 * NeuralMed button. Sharp corners, Geist Mono uppercase label,
 * 150ms ease-out transitions. Filled variants darken on hover;
 * outline/light variants tint to the warm-gray surface.
 */
export function Button({
  variant = "primary", // primary | dark | light | ghost | danger
  size = "md",         // sm | md | bar
  arrow = false,       // "→" prefix revealed on hover (source: "→ LET'S TALK")
  block = false,
  disabled = false,
  children,
  style,
  ...rest
}) {
  const [hover, setHover] = useState(false);
  const [press, setPress] = useState(false);

  const palettes = {
    primary: { bg: "var(--brand-primary)", color: "var(--text-on-primary)", border: "1px solid var(--brand-primary)", hoverBg: "var(--brand-primary-strong)", pressBg: "#3448b8" },
    dark:    { bg: "var(--ink)", color: "var(--white)", border: "1px solid var(--ink)", hoverBg: "var(--black)", pressBg: "var(--black)" },
    light:   { bg: "var(--white)", color: "var(--text-primary)", border: "1px solid var(--white)", hoverBg: "var(--bg-2)", pressBg: "var(--bg-3)" },
    ghost:   { bg: "transparent", color: "var(--text-primary)", border: "1px solid var(--border)", hoverBg: "var(--bg-2)", pressBg: "var(--bg-3)" },
    danger:  { bg: "var(--danger)", color: "var(--white)", border: "1px solid var(--danger)", hoverBg: "#c94d00", pressBg: "#b34500" },
  };
  const sizes = {
    sm:  { padding: "8px 16px", fontSize: "12px" },
    md:  { padding: "12px 20px", fontSize: "14px" },
    bar: { padding: "20px 24px", fontSize: "14px", width: "100%" },
  };
  const p = palettes[variant] || palettes.primary;
  const s = sizes[size] || sizes.md;

  const styles = {
    display: block || size === "bar" ? "flex" : "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "8px",
    fontFamily: "var(--font-mono)",
    fontWeight: 500,
    letterSpacing: "var(--tracking-label)",
    textTransform: "uppercase",
    borderRadius: 0,
    cursor: disabled ? "default" : "pointer",
    transition: "background-color var(--duration-fast) var(--ease-enter), color var(--duration-fast) var(--ease-enter)",
    background: disabled ? "var(--bg-3)" : press ? p.pressBg : hover ? p.hoverBg : p.bg,
    color: disabled ? "var(--text-faint)" : p.color,
    border: disabled ? "1px solid var(--bg-3)" : p.border,
    width: block ? "100%" : s.width,
    padding: s.padding,
    fontSize: s.fontSize,
    ...style,
  };

  return (
    <button
      type="button"
      disabled={disabled}
      style={styles}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => { setHover(false); setPress(false); }}
      onMouseDown={() => setPress(true)}
      onMouseUp={() => setPress(false)}
      {...rest}
    >
      {arrow && (
        <span
          aria-hidden="true"
          style={{
            display: "inline-block",
            maxWidth: hover ? "16px" : "0px",
            opacity: hover ? 1 : 0,
            overflow: "hidden",
            transition: "max-width var(--duration-fast) var(--ease-enter), opacity var(--duration-fast) var(--ease-enter)",
          }}
        >
          →
        </span>
      )}
      {children}
    </button>
  );
}
