import React, { useState } from "react";

/**
 * NeuralMed footer — dark ink section: link columns in mono uppercase,
 * oversized brand line, hairline-separated bottom bar.
 */
export function Footer({
  brand = "NeuralMed",
  tagline = "Less time on documentation. More time with the patient.",
  columns = [],
  note = "© 2026 NeuralMed. GDPR-native. Made in Bucharest.",
  style,
  ...rest
}) {
  return (
    <footer style={{ background: "var(--surface-dark-deep)", color: "var(--white)", padding: "64px 32px 24px", boxSizing: "border-box", ...style }} {...rest}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "48px", justifyContent: "space-between", marginBottom: "64px" }}>
        <div style={{ maxWidth: "320px" }}>
          <div style={{ fontFamily: "var(--font-mono)", fontWeight: 700, fontSize: "18px", letterSpacing: "0.04em", textTransform: "uppercase", marginBottom: "12px" }}>{brand}</div>
          <p style={{ fontFamily: "var(--font-mono)", fontSize: "13px", lineHeight: 1.5, color: "var(--text-muted-on-dark)", margin: 0, textTransform: "uppercase", letterSpacing: "0.04em" }}>{tagline}</p>
        </div>
        <div style={{ display: "flex", gap: "64px", flexWrap: "wrap" }}>
          {columns.map((col) => (
            <div key={col.title} style={{ display: "flex", flexDirection: "column", gap: "10px", minWidth: "140px" }}>
              <span style={{ fontFamily: "var(--font-mono)", fontSize: "11px", letterSpacing: "0.05em", textTransform: "uppercase", color: "var(--text-muted-on-dark)" }}>{col.title}</span>
              {col.links.map((l) => (
                <FooterLink key={l.label} {...l} />
              ))}
            </div>
          ))}
        </div>
      </div>
      <div style={{ borderTop: "1px solid var(--border-on-dark)", paddingTop: "20px", display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "12px" }}>
        <span style={{ fontFamily: "var(--font-mono)", fontSize: "11px", letterSpacing: "0.05em", textTransform: "uppercase", color: "var(--text-muted-on-dark)" }}>{note}</span>
        <span style={{ fontFamily: "var(--font-mono)", fontSize: "11px", letterSpacing: "0.05em", textTransform: "uppercase", color: "var(--text-muted-on-dark)" }}>RO · EN</span>
      </div>
    </footer>
  );
}

function FooterLink({ label, href = "#" }) {
  const [hover, setHover] = useState(false);
  return (
    <a
      href={href}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        fontFamily: "var(--font-mono)",
        fontSize: "13px",
        letterSpacing: "0.04em",
        textTransform: "uppercase",
        textDecoration: "none",
        color: hover ? "var(--white)" : "#c5c2bd",
        transition: "color var(--duration-fast) var(--ease-enter)",
      }}
    >
      {label}
    </a>
  );
}
