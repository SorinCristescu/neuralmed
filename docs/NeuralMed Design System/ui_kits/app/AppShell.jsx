function AppShell({ screen, onNavigate, children }) {
  const { Badge } = window.NeuralMedDesignSystem_d40eca;
  const nav = [
    { key: "today", label: "Today" },
    { key: "scribe", label: "Scribe" },
    { key: "recall", label: "Recall" },
    { key: "forms", label: "Forms", disabled: true },
    { key: "billing", label: "Billing", disabled: true },
  ];
  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100vh", background: "var(--bg-1)" }}>
      <header style={{ display: "flex", alignItems: "center", gap: "16px", padding: "12px 20px", borderBottom: "1px solid var(--border)", flex: "none" }}>
        <img src="../../assets/logos/neuralmed-wordmark.png" alt="NeuralMed" style={{ height: "22px", display: "block" }} />
        <span className="nm-caption" style={{ borderLeft: "1px dashed var(--border-muted)", paddingLeft: "16px" }}>Cabinet Dr. Mărculescu — Cardiologie</span>
        <span style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: "12px" }}>
          <Badge tone="success">Scribe ready</Badge>
          <span className="nm-label" style={{ fontSize: "12px" }}>Dr. E. Mărculescu</span>
          <span style={{ width: "28px", height: "28px", background: "var(--ink)", color: "#fff", display: "inline-flex", alignItems: "center", justifyContent: "center", fontFamily: "var(--font-mono)", fontSize: "11px" }}>EM</span>
        </span>
      </header>
      <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
        <nav style={{ width: "200px", flex: "none", borderRight: "1px solid var(--border)", display: "flex", flexDirection: "column", padding: "16px 0" }}>
          {nav.map((item) => (
            <NavItem key={item.key} item={item} active={screen === item.key} onNavigate={onNavigate} />
          ))}
          <p className="nm-caption" style={{ margin: "auto 16px 8px", fontSize: "10px", color: "var(--text-faint)" }}>
            Forms & billing: not yet designed
          </p>
        </nav>
        <main style={{ flex: 1, overflow: "auto", padding: "24px 28px", boxSizing: "border-box" }}>{children}</main>
      </div>
    </div>
  );
}

function NavItem({ item, active, onNavigate }) {
  const [hover, setHover] = React.useState(false);
  return (
    <button
      type="button"
      disabled={item.disabled}
      onClick={() => onNavigate(item.key)}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        textAlign: "left",
        border: "none",
        borderLeft: active ? "2px solid var(--brand-primary)" : "2px solid transparent",
        background: active ? "var(--bg-2)" : hover && !item.disabled ? "var(--bg-2)" : "transparent",
        cursor: item.disabled ? "default" : "pointer",
        padding: "10px 16px",
        fontFamily: "var(--font-mono)",
        fontSize: "13px",
        fontWeight: 500,
        letterSpacing: "0.04em",
        textTransform: "uppercase",
        color: item.disabled ? "var(--text-faint)" : active ? "var(--text-primary)" : "var(--text-muted)",
        transition: "background-color var(--duration-fast) var(--ease-enter), color var(--duration-fast) var(--ease-enter)",
      }}
    >
      {item.label}
    </button>
  );
}

Object.assign(window, { AppShell });
