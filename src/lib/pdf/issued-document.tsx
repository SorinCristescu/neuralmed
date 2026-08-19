import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";

// Issued-document PDF (W7). One renderer for all six free-form documents —
// medical letter, private referral, investigation recommendation, attestation,
// visit summary, second-opinion pack — because they differ in their BODY, not
// their letterhead. The body arrives already rendered and physician-edited.
//
// Deliberately mirrors src/lib/pdf/referral.tsx rather than sharing a base: it
// is 60 lines of stylesheet, and the referral PDF is a shipped artefact whose
// layout must not shift because a second document wanted a different margin.
//
// ⚠️ Statutory CNAS forms never reach this file. Their layout is prescribed
// and unpublished (state-platform-alignment.md §3.5); issueGuard refuses them
// upstream, and the catalogue gives them no body to render.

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
  body: { lineHeight: 1.5, marginTop: 8 },
  signature: { marginTop: 40, alignItems: "flex-end" },
  signatureLine: {
    width: 220,
    borderTop: "1 solid #111",
    paddingTop: 6,
    textAlign: "center",
  },
  small: { fontSize: 9, color: "#555" },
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

export type IssuedDocumentPdfData = {
  title: string;
  body: string;
  practiceName: string;
  practiceAddress: string;
  physicianName: string;
  physicianSpecialty: string;
  parafa: string;
  patientName: string;
  issuedAt: string;
};

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("ro-RO", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Bucharest",
  });

export function IssuedDocumentPdf({ data }: { data: IssuedDocumentPdfData }) {
  return (
    <Document title={`${data.title} — ${data.patientName}`}>
      <Page size="A4" style={styles.page}>
        <View style={styles.letterhead}>
          <Text style={styles.practice}>{data.practiceName}</Text>
          {data.practiceAddress ? (
            <Text style={styles.sub}>{data.practiceAddress}</Text>
          ) : null}
        </View>

        <Text style={styles.title}>{data.title}</Text>

        {/* The body is pre-rendered and physician-confirmed. Newlines are
            preserved as written — a physician who formatted their letter in
            paragraphs gets paragraphs. */}
        <View style={styles.body}>
          {data.body.split("\n").map((line, i) => (
            <Text key={i}>{line || " "}</Text>
          ))}
        </View>

        <View style={styles.signature}>
          <View style={styles.signatureLine}>
            <Text>{data.physicianName}</Text>
            {data.physicianSpecialty ? (
              <Text style={styles.small}>{data.physicianSpecialty}</Text>
            ) : null}
            {data.parafa ? (
              <Text style={styles.small}>Parafa {data.parafa}</Text>
            ) : null}
          </View>
        </View>

        <Text style={styles.footer} fixed>
          Emis la {fmtDate(data.issuedAt)} · {data.practiceName}
        </Text>
      </Page>
    </Document>
  );
}
