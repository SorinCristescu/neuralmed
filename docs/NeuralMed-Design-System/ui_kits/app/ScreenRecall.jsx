const recallInit = [
  { id: 1, patient: "M. Ionescu", condition: "AFib — INR", due: "Due now", overdue: true, last: "12 May" },
  { id: 2, patient: "C. Stancu", condition: "Heart failure", due: "This week", overdue: false, last: "3 Apr" },
  { id: 3, patient: "D. Marin", condition: "Hypertension", due: "This week", overdue: false, last: "28 Mar" },
  { id: 4, patient: "L. Vasile", condition: "Post-MI follow-up", due: "Next week", overdue: false, last: "19 Apr" },
];

function ScreenRecall() {
  const { Table, Badge, Button, Card, Stat } = window.NeuralMedDesignSystem_d40eca;
  const [sent, setSent] = React.useState({});
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px", maxWidth: "900px" }} data-screen-label="Recall">
      <div style={{ display: "flex", alignItems: "baseline", gap: "16px" }}>
        <h1 style={{ fontFamily: "var(--font-display)", fontSize: "32px", fontWeight: 700, letterSpacing: "-0.02em" }}>Chronic patient recall</h1>
        <span className="nm-caption">Monitoring windows from confirmed notes — nobody tracked by memory</span>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "24px", borderTop: "1px dashed var(--border-muted)", paddingTop: "20px" }}>
        <Stat value="4" label="Due within two weeks" />
        <Stat value="1" label="Overdue" tone="danger" />
        <Stat value="9" label="Recalled this month" tone="teal" />
      </div>

      <Card variant="outline" padding={0}>
        <Table
          columns={[
            { key: "patient", label: "Patient" },
            { key: "condition", label: "Monitoring" },
            { key: "last", label: "Last visit" },
            { key: "due", label: "Window" },
            { key: "action", label: "", align: "right" },
          ]}
          rows={recallInit.map((r) => ({
            patient: r.patient,
            condition: r.condition,
            last: r.last,
            due: <Badge tone={r.overdue ? "danger" : "neutral"}>{r.due}</Badge>,
            action: sent[r.id]
              ? <Badge tone="success">WhatsApp sent</Badge>
              : <Button size="sm" variant="ghost" onClick={() => setSent((s) => ({ ...s, [r.id]: true }))}>Send recall</Button>,
          }))}
        />
      </Card>
      <p className="nm-caption" style={{ margin: 0 }}>
        Messages go out via WhatsApp with the practice's name; replies are classified and escalated to you only when concerning.
      </p>
    </div>
  );
}

Object.assign(window, { ScreenRecall });
