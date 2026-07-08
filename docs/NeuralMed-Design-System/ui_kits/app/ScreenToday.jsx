function ScreenToday({ onOpenScribe }) {
  const { Table, Badge, Card, Stat, Button } = window.NeuralMedDesignSystem_d40eca;
  const appointments = [
    { time: "09:00", patient: "M. Ionescu", reason: "INR monitoring", source: "WhatsApp", status: <Badge tone="success">Confirmed</Badge> },
    { time: "09:30", patient: "A. Popa", reason: "Cardiac follow-up", source: "Reception", status: <Badge tone="success">Confirmed</Badge> },
    { time: "10:00", patient: "V. Dumitru", reason: "Chest pain — triaged", source: "AI phone", status: <Badge tone="danger">Urgent</Badge> },
    { time: "10:30", patient: "I. Georgescu", reason: "First consultation", source: "WhatsApp", status: <Badge>Pre-visit form sent</Badge> },
    { time: "11:00", patient: "S. Radu", reason: "Hypertension check", source: "Portal", status: <Badge tone="success">Confirmed</Badge> },
  ];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }} data-screen-label="Today">
      <div style={{ display: "flex", alignItems: "baseline", gap: "16px" }}>
        <h1 style={{ fontFamily: "var(--font-display)", fontSize: "32px", fontWeight: 700, letterSpacing: "-0.02em" }}>Tuesday, 7 July</h1>
        <span className="nm-caption">12 patients · 3 notes to review</span>
        <span style={{ marginLeft: "auto" }}><Button variant="primary" size="sm" arrow onClick={onOpenScribe}>Review scribe drafts</Button></span>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "24px", borderTop: "1px dashed var(--border-muted)", paddingTop: "20px" }}>
        <Stat value="12" label="Booked today" />
        <Stat value="3" label="Drafts awaiting review" tone="teal" />
        <Stat value="1" label="Escalated by triage" tone="danger" />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: "24px", alignItems: "start" }}>
        <Card variant="outline" padding={0}>
          <div className="nm-caption" style={{ padding: "12px", borderBottom: "1px solid var(--border)" }}>Schedule</div>
          <Table
            columns={[
              { key: "time", label: "Time" },
              { key: "patient", label: "Patient" },
              { key: "reason", label: "Reason" },
              { key: "source", label: "Booked via" },
              { key: "status", label: "Status", align: "right" },
            ]}
            rows={appointments}
            dense
          />
        </Card>
        <Card padding={0}>
          <div className="nm-caption" style={{ padding: "12px", borderBottom: "1px solid var(--border)" }}>Reception feed</div>
          {[
            ["10:41", "WhatsApp bot booked S. Radu — no human touch needed."],
            ["10:12", "Missed call → AI phone fallback answered, identified itself, booked V. Dumitru."],
            ["09:55", "Follow-up reply from M. Ionescu classified: reassuring."],
            ["09:20", "Recall message sent to 4 chronic patients due this week."],
          ].map(([time, text]) => (
            <div key={time} style={{ display: "flex", gap: "12px", padding: "12px", borderBottom: "1px dashed var(--border-muted)" }}>
              <span className="nm-caption" style={{ flex: "none" }}>{time}</span>
              <span style={{ fontFamily: "var(--font-mono)", fontSize: "13px", lineHeight: 1.5 }}>{text}</span>
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}

Object.assign(window, { ScreenToday });
