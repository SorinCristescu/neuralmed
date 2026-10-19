import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";

import type { ReferralPdfData } from "@/features/documents/server/referral";

// Referral letter PDF (TASK-088): practice letterhead, parties, the
// physician-confirmed body, signature line. Same spare register as the
// prescription PDF; rendered server-side only.

const styles = StyleSheet.create({
  page: { padding: 48, fontSize: 11, fontFamily: "Helvetica", color: "#111" },
  letterhead: { borderBottom: "2 solid #111", paddingBottom: 12, marginBottom: 24 },
  practice: { fontSize: 16, fontFamily: "Helvetica-Bold" },
  sub: { fontSize: 9, color: "#555", marginTop: 2 },
  title: {
    fontSize: 13,
    fontFamily: "Helvetica-Bold",
    marginBottom: 16,
    textTransform: "uppercase",
    letterSpacing: 1,
  },
  meta: { flexDirection: "row", justifyContent: "space-between", marginBottom: 20 },
  metaBlock: { maxWidth: "48%" },
  label: { fontSize: 8, color: "#555", textTransform: "uppercase", letterSpacing: 0.5 },
  value: { marginTop: 2 },
  body: { lineHeight: 1.5, marginTop: 8 },
  signature: { marginTop: 40, alignItems: "flex-end" },
  signatureLine: { width: 220, borderTop: "1 solid #111", paddingTop: 6, textAlign: "center" },
  footer: {
    position: "absolute",
    bottom: 36,
    left: 48,
    right: 48,
    fontSize: 8,
    color: "#777",
    borderTop: "1 solid #ddd",
    paddingTop: 8,
  },
});

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("ro-RO", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Bucharest",
  });

export function ReferralPdf({ data }: { data: ReferralPdfData }) {
  return (
    <Document title={`Scrisoare de trimitere — ${data.patientName}`}>
      <Page size="A4" style={styles.page}>
        <View style={styles.letterhead}>
          <Text style={styles.practice}>{data.practiceName}</Text>
          {data.practiceAddress && <Text style={styles.sub}>{data.practiceAddress}</Text>}
          <Text style={styles.sub}>Document generat prin NeuralMed</Text>
        </View>

        <Text style={styles.title}>Scrisoare de trimitere</Text>

        <View style={styles.meta}>
          <View style={styles.metaBlock}>
            <Text style={styles.label}>Pacient</Text>
            <Text style={styles.value}>{data.patientName}</Text>
          </View>
          <View style={styles.metaBlock}>
            <Text style={styles.label}>Către</Text>
            <Text style={styles.value}>{data.recipient}</Text>
          </View>
        </View>

        <Text style={styles.body}>{data.body}</Text>

        <View style={styles.signature}>
          <View style={styles.signatureLine}>
            <Text>{data.physicianName}</Text>
            {data.physicianSpecialty && (
              <Text style={styles.sub}>{data.physicianSpecialty}</Text>
            )}
            {data.parafa && <Text style={styles.sub}>Cod parafă: {data.parafa}</Text>}
            <Text style={styles.sub}>Semnătură și parafă</Text>
          </View>
        </View>

        <View style={styles.footer}>
          <Text>
            Confirmată de medic la {fmtDate(data.confirmedAt)}. Conținut
            redactat și verificat de medicul semnatar.
          </Text>
        </View>
      </Page>
    </Document>
  );
}
