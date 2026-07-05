function Hairline({ style }) {
  return <div style={{ borderLeft: "1px dashed var(--border-muted)", ...style }}></div>;
}

function Section({ children, style }) {
  return (
    <section style={{ maxWidth: "1200px", margin: "0 auto", padding: "96px 32px 0", boxSizing: "border-box", ...style }}>
      {children}
    </section>
  );
}

function WebsiteHome() {
  const { Button, NavBar, Footer, SectionChip, Stat, Card } = window.NeuralMedDesignSystem_d40eca;
  return (
    <div style={{ background: "var(--bg-1)" }}>
      <NavBar
        logoSrc="../../assets/logos/neuralmed-wordmark.png"
        links={[{ label: "Scribe" }, { label: "Reception" }, { label: "Recall" }, { label: "Pricing" }]}
        ctaLabel="Book a call"
      />

      {/* HERO */}
      <Section style={{ paddingTop: "48px" }} data-screen-label="Hero">
        <SectionChip number="01" label="Intro" />
        <h1 style={{ fontFamily: "var(--font-display)", fontSize: "84px", fontWeight: 700, letterSpacing: "-0.03em", lineHeight: 1.0, margin: "32px 0 24px", maxWidth: "820px" }}>
          Documentation that finishes with the visit
        </h1>
        <p className="nm-label" style={{ maxWidth: "440px", margin: "0 0 40px", lineHeight: 1.6 }}>
          NeuralMed automates the work around the medical act — reception, notes, recall, CNAS reporting. Never the clinical decision.
        </p>
        <div style={{ display: "flex", gap: "0px" }}>
          <Button variant="light" size="bar" arrow style={{ border: "1px solid var(--border)" }}>Schedule an assessment</Button>
          <Button variant="dark" size="bar">How it works</Button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", marginTop: "64px", borderTop: "1px dashed var(--border-muted)" }}>
          <div style={{ padding: "24px 24px 0 0", borderRight: "1px dashed var(--border-muted)" }}>
            <Stat label="Cut documentation time by up to 50%" />
          </div>
          <div style={{ padding: "24px", borderRight: "1px dashed var(--border-muted)" }}>
            <Stat label="No missed call becomes a lost appointment" />
          </div>
          <div style={{ padding: "24px" }}>
            <Stat label="From intake to CNAS reporting" />
          </div>
        </div>
      </Section>

      {/* WHAT IT IS NOT */}
      <Section data-screen-label="What it is not">
        <SectionChip number="02" label="What it is not" tone="dark" />
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "48px", marginTop: "32px" }}>
          <h2 style={{ fontFamily: "var(--font-display)", fontSize: "48px", fontWeight: 700, letterSpacing: "-0.02em", lineHeight: 1.05, margin: 0 }}>
            Not a diagnostic tool. Not another practice-management suite.
          </h2>
          <div style={{ borderLeft: "1px dashed var(--border-muted)", paddingLeft: "48px" }}>
            <p style={{ fontFamily: "var(--font-mono)", fontSize: "15px", lineHeight: 1.6, margin: "0 0 16px" }}>
              The AI doesn't generate a diagnosis — it drafts the note from what was said.
              You confirm, you decide, you sign, same as now.
            </p>
            <p style={{ fontFamily: "var(--font-mono)", fontSize: "15px", lineHeight: 1.6, color: "var(--text-muted)", margin: 0 }}>
              Nothing enters the medical record without an explicit click. Uncertainty
              escalates to a human — never the reverse.
            </p>
          </div>
        </div>
      </Section>

      {/* HOW IT WORKS */}
      <Section data-screen-label="How it works">
        <SectionChip number="03" label="How it works" />
        <div style={{ marginTop: "32px", borderTop: "1px solid var(--border)" }}>
          {[
            ["01", "Record with consent", "The scribe listens during the consultation — consent displayed, audio never leaves the EU."],
            ["02", "Redact before anything else", "PHI is stripped locally before any text reaches a language model. GDPR-native, not adapted."],
            ["03", "Extract to your form schema", "Your own forms define exactly which fields the AI drafts. Cardiology and dermatology run the same system, differently."],
            ["04", "You confirm and sign", "Field-by-field review between patients. A quick confirmation, not an evening of typing."],
          ].map(([num, title, body]) => (
            <div key={num} style={{ display: "grid", gridTemplateColumns: "80px 1fr 1.2fr", gap: "24px", padding: "28px 0", borderBottom: "1px solid var(--border)", alignItems: "baseline" }}>
              <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: "28px", height: "28px", background: "var(--brand-primary)", color: "#fff", fontFamily: "var(--font-mono)", fontSize: "12px", alignSelf: "start" }}>{num}</span>
              <h3 style={{ fontFamily: "var(--font-display)", fontSize: "24px", fontWeight: 600, margin: 0 }}>{title}</h3>
              <p style={{ fontFamily: "var(--font-mono)", fontSize: "14px", lineHeight: 1.6, color: "var(--text-muted)", margin: 0 }}>{body}</p>
            </div>
          ))}
        </div>
      </Section>

      {/* RESULTS BAND */}
      <div style={{ background: "var(--surface-dark)", marginTop: "96px", padding: "64px 32px" }} data-screen-label="Results">
        <div style={{ maxWidth: "1200px", margin: "0 auto", display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "48px" }}>
          <Stat value="50%" label="Less time on documentation" onDark />
          <Stat value="70%+" label="Drafts confirmed without major edits" tone="teal" onDark />
          <Stat value="0" label="Notes entering the record without your signature" onDark />
        </div>
      </div>

      {/* PRICING */}
      <div style={{ background: "var(--surface-dark-deep)", padding: "96px 32px" }} data-screen-label="Pricing">
        <div style={{ maxWidth: "1200px", margin: "0 auto" }}>
          <SectionChip number="04" label="Pricing" />
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0px", marginTop: "40px", border: "1px solid var(--border-on-dark)" }}>
            {[
              ["Starter", "€149", "Solo practice. Scribe + reception, owner seat included."],
              ["Professional", "€349", "The daily-habit tier. Full recall loop + CNAS reporting."],
              ["Premium", "€599", "Multi-doctor clinics. Priority support, every module."],
            ].map(([tier, price, body], i) => (
              <div key={tier} style={{ padding: "32px", borderRight: i < 2 ? "1px solid var(--border-on-dark)" : "none", color: "#fff" }}>
                <div className="nm-caption" style={{ color: "var(--text-muted-on-dark)", marginBottom: "16px" }}>{tier}</div>
                <div style={{ fontFamily: "var(--font-display)", fontSize: "48px", fontWeight: 600, letterSpacing: "-0.02em" }}>{price}<span style={{ fontSize: "16px", fontWeight: 400, color: "var(--text-muted-on-dark)" }}> /mo</span></div>
                <p style={{ fontFamily: "var(--font-mono)", fontSize: "13px", lineHeight: 1.6, color: "var(--text-muted-on-dark)", margin: "16px 0 24px" }}>{body}</p>
                <Button variant={i === 1 ? "primary" : "light"} block arrow>Start pilot</Button>
              </div>
            ))}
          </div>
          <p className="nm-caption" style={{ color: "var(--text-muted-on-dark)", marginTop: "16px" }}>
            Per clinic. Each additional onboarded physician adds a per-seat fee at the clinic's tier.
          </p>
        </div>
      </div>

      <Footer
        columns={[
          { title: "Product", links: [{ label: "Ai Scribe" }, { label: "Reception" }, { label: "Recall" }, { label: "Billing" }] },
          { title: "Company", links: [{ label: "Contact" }, { label: "GDPR" }, { label: "Terms" }] },
        ]}
      />
    </div>
  );
}

Object.assign(window, { WebsiteHome });
