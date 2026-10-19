import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";

import type { PrescriptionPdfData } from "@/features/portal/server/actions";

// Prescription PDF letterhead (TASK-059, FR-025). Deliberately spare: the
// practice header, the parties, the confirmed lines — a printable record,
// not a stylized brochure. Rendered server-side (route handler) only.

const styles = StyleSheet.create({
  page: { padding: 48, fontSize: 11, fontFamily: "Helvetica", color: "#111" },
  letterhead: { borderBottom: "2 solid #111", paddingBottom: 12, marginBottom: 24 },
  practice: { fontSize: 16, fontFamily: "Helvetica-Bold" },
  sub: { fontSize: 9, color: "#555", marginTop: 2 },
  title: { fontSize: 13, fontFamily: "Helvetica-Bold", marginBottom: 16, textTransform: "uppercase", letterSpacing: 1 },
  meta: { flexDirection: "row", justifyContent: "space-between", marginBottom: 20 },
  metaBlock: { maxWidth: "48%" },
  label: { fontSize: 8, color: "#555", textTransform: "uppercase", letterSpacing: 0.5 },
  value: { marginTop: 2 },
  line: { flexDirection: "row", borderBottom: "1 solid #ddd", paddingVertical: 8 },
  lineNo: { width: 24, color: "#555" },
  lineBody: { flex: 1 },
  drug: { fontFamily: "Helvetica-Bold" },
  detail: { color: "#333", marginTop: 2 },
  footer: { position: "absolute", bottom: 36, left: 48, right: 48, fontSize: 8, color: "#777", borderTop: "1 solid #ddd", paddingTop: 8 },
});

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("ro-RO", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Bucharest",
  });

export function PrescriptionPdf({ data }: { data: PrescriptionPdfData }) {
  return (
    <Document title={`Rețetă — ${data.patientName}`}>
      <Page size="A4" style={styles.page}>
        <View style={styles.letterhead}>
          <Text style={styles.practice}>{data.practiceName}</Text>
          <Text style={styles.sub}>Document generat prin NeuralMed</Text>
        </View>

        <Text style={styles.title}>Rețetă medicală</Text>

        <View style={styles.meta}>
          <View style={styles.metaBlock}>
            <Text style={styles.label}>Pacient</Text>
            <Text style={styles.value}>{data.patientName}</Text>
          </View>
          <View style={styles.metaBlock}>
            <Text style={styles.label}>Medic</Text>
            <Text style={styles.value}>{data.physicianName}</Text>
            {data.parafa && <Text style={styles.sub}>Cod parafă: {data.parafa}</Text>}
          </View>
          <View style={styles.metaBlock}>
            <Text style={styles.label}>Data</Text>
            <Text style={styles.value}>{fmtDate(data.date)}</Text>
          </View>
        </View>

        {data.lines.map((l, i) => (
          <View key={i} style={styles.line} wrap={false}>
            <Text style={styles.lineNo}>{i + 1}.</Text>
            <View style={styles.lineBody}>
              <Text style={styles.drug}>{l.drug}</Text>
              <Text style={styles.detail}>
                {[l.dose, l.frequency, l.duration]
                  .filter((p): p is string => Boolean(p))
                  .join(" · ") || "—"}
              </Text>
            </View>
          </View>
        ))}

        <Text style={styles.footer}>
          Rețetă emisă pe baza notei de consultație confirmate de medic.
          Documentul reflectă exact liniile confirmate — pentru orice
          nelămurire, contactați cabinetul.
        </Text>
      </Page>
    </Document>
  );
}
