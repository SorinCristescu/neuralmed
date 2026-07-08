const scribeDraftFields = [
  { key: "motiv", label: "Reason for visit", value: "Periodic INR monitoring; reports mild fatigue over the last two weeks." },
  { key: "istoric", label: "History of present illness", value: "Patient on acenocoumarol since 2023 (atrial fibrillation). No bleeding events. Diet unchanged." },
  { key: "examen", label: "Clinical examination", value: "BP 135/82 mmHg. HR 74, irregularly irregular. No peripheral edema." },
  { key: "diagnostic", label: "Diagnosis (ICD-10)", value: "I48.2 — Chronic atrial fibrillation", typed: true },
  { key: "plan", label: "Plan", value: "Continue acenocoumarol at current dose. Repeat INR in 4 weeks. Recall scheduled automatically." },
];

function ScreenScribe() {
  const { Badge, Button, Dialog } = window.NeuralMedDesignSystem_d40eca;
  const [confirmed, setConfirmed] = React.useState({});
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [signed, setSigned] = React.useState(false);
  const allConfirmed = scribeDraftFields.every((f) => confirmed[f.key]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "20px", maxWidth: "820px" }} data-screen-label="Scribe review">
      <div style={{ display: "flex", alignItems: "baseline", gap: "16px", flexWrap: "wrap" }}>
        <h1 style={{ fontFamily: "var(--font-display)", fontSize: "32px", fontWeight: 700, letterSpacing: "-0.02em" }}>M. Ionescu — 09:00</h1>
        {signed ? <Badge tone="success">Signed</Badge> : <Badge tone="accent">Draft</Badge>}
        <span className="nm-caption" style={{ marginLeft: "auto" }}>Audio 11:42 · consent displayed · PHI redacted before extraction</span>
      </div>

      <p style={{ fontFamily: "var(--font-mono)", fontSize: "13px", lineHeight: 1.6, color: "var(--text-muted)", margin: 0, borderLeft: "2px solid var(--brand-primary)", paddingLeft: "12px" }}>
        Drafted from your consultation — extracted to your own note template.
        Nothing enters the record until you confirm each field and sign.
      </p>

      <div style={{ border: "1px solid var(--border)" }}>
        {scribeDraftFields.map((f, i) => {
          const done = !!confirmed[f.key];
          return (
            <div key={f.key} style={{ display: "grid", gridTemplateColumns: "200px 1fr 120px", gap: "16px", padding: "16px", borderBottom: i < scribeDraftFields.length - 1 ? "1px solid var(--border)" : "none", background: done ? "var(--success-soft)" : "var(--bg-1)", transition: "background-color 150ms ease-out", alignItems: "start" }}>
              <div>
                <div className="nm-caption" style={{ marginBottom: "4px" }}>{f.label}</div>
                {f.typed && <Badge tone="outline" style={{ fontSize: "10px" }}>Autocomplete only</Badge>}
              </div>
              <p style={{ fontFamily: "var(--font-mono)", fontSize: "14px", lineHeight: 1.6, margin: 0 }}>{f.value}</p>
              <Button
                variant={done ? "ghost" : "dark"}
                size="sm"
                disabled={signed}
                onClick={() => setConfirmed({ ...confirmed, [f.key]: !done })}
                style={{ justifySelf: "end" }}
              >
                {done ? "✓ Ok" : "Confirm"}
              </Button>
            </div>
          );
        })}
      </div>

      <Button variant="primary" size="bar" arrow disabled={!allConfirmed || signed} onClick={() => setDialogOpen(true)}>
        {signed ? "Note signed and filed" : "Confirm & sign note"}
      </Button>
      {!allConfirmed && !signed && (
        <p className="nm-caption" style={{ margin: "-8px 0 0" }}>Confirm every field to enable signing.</p>
      )}

      <Dialog
        open={dialogOpen}
        title="Sign clinical note"
        confirmLabel="Sign note"
        cancelLabel="Keep editing"
        onConfirm={() => { setSigned(true); setDialogOpen(false); }}
        onClose={() => setDialogOpen(false)}
      >
        The note enters M. Ionescu's record under your signature. Follow-up,
        recall and CNAS reporting are generated from it automatically.
      </Dialog>
    </div>
  );
}

Object.assign(window, { ScreenScribe });
