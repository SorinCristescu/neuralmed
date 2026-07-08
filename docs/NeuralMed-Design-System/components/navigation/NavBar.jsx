import React, { useState } from "react";
import { Button } from "../forms/Button.jsx";

/**
 * NeuralMed top navigation: logo left, mono uppercase links center-right,
 * boxed CTA + burger at far right. Transparent over the page; 1px bottom
 * hairline optional.
 */
export function NavBar({
  logoSrc,
  brand = "NeuralMed",
  links = [],
  ctaLabel = "Book a call",
  onCta,
  bordered = false,
  style,
  ...rest
}) {
  return (
    <nav
      style={{
        display: "flex",
        alignItems: "center",
        gap: "24px",
        padding: "16px 32px",
        borderBottom: bordered ? "1px solid var(--border)" : "none",
        background: "transparent",
        boxSizing: "border-box",
        ...style,
      }}
      {...rest}
    >
      <a href="#" style={{ display: "flex", alignItems: "center", gap: "10px", textDecoration: "none", marginRight: "auto" }}>
        {logoSrc ? (
          <img src={logoSrc} alt={brand} style={{ height: "28px", display: "block" }} />
        ) : (
          <span style={{ fontFamily: "var(--font-mono)", fontWeight: 700, fontSize: "16px", letterSpacing: "0.04em", textTransform: "uppercase", color: "var(--text-primary)" }}>
            {brand}
          </span>
        )}
      </a>
      <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
        {links.map((link) => (
          <NavLink key={link.label} {...link} />
        ))}
      </div>
      <div style={{ display: "flex", alignItems: "stretch", gap: "0px" }}>
        <Button variant="light" style={{ border: "1px solid var(--bg-3)" }} onClick={onCta}>{ctaLabel}</Button>
        <Burger />
      </div>
    </nav>
  );
}

function NavLink({ label, href = "#", active = false, onClick }) {
  const [hover, setHover] = useState(false);
  return (
    <a
      href={href}
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        fontFamily: "var(--font-mono)",
        fontSize: "13px",
        fontWeight: 500,
        letterSpacing: "var(--tracking-label)",
        textTransform: "uppercase",
        textDecoration: "none",
        padding: "8px 12px",
        color: active ? "var(--brand-primary)" : hover ? "var(--text-primary)" : "var(--text-muted)",
        transition: "color var(--duration-fast) var(--ease-enter)",
      }}
    >
      {label}
    </a>
  );
}

function Burger() {
  const [hover, setHover] = useState(false);
  return (
    <button
      type="button"
      aria-label="Menu"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        width: "46px",
        border: "none",
        borderRadius: 0,
        background: hover ? "var(--black)" : "var(--ink)",
        cursor: "pointer",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: "5px",
        transition: "background-color var(--duration-fast) var(--ease-enter)",
      }}
    >
      <span style={{ width: "18px", height: "2px", background: "var(--white)", display: "block" }}></span>
      <span style={{ width: "18px", height: "2px", background: "var(--white)", display: "block" }}></span>
    </button>
  );
}
