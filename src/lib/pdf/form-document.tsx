import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";

import { PDF_FONT } from "@/lib/pdf/fonts";

// A medical document produced from a FORM (0080): header from the practice and
// patient record, then the form's sections in order, each field as label and
// value. One renderer for every form-based document: what differs between a
// scrisoare medicală and an adeverință is the form, not the page.
//
// Callers must registerPdfFonts() before rendering: the body is Romanian, and
// the built-in Helvetica has no ș/ț.

const styles = StyleSheet.create({
  page: { padding: 40, fontSize: 10, fontFamily: PDF_FONT, color: "#111" },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderBottom: "1.5 solid #111",
    paddingBottom: 10,
    marginBottom: 14,
    gap: 16,
  },
  headerCol: { flex: 1, gap: 2 },
  practice: { fontSize: 12, fontWeight: "bold" },
  meta: { fontSize: 9, color: "#333" },
  title: {
    fontSize: 14,
    fontWeight: "bold",
    textAlign: "center",
    textTransform: "uppercase",
    letterSpacing: 1,
    marginBottom: 12,
  },
  patient: {
    border: "1 solid #999",
    padding: 8,
    marginBottom: 12,
    gap: 2,
  },
  section: { marginTop: 8 },
  sectionTitle: {
    fontSize: 10,
    fontWeight: "bold",
    textTransform: "uppercase",
    borderBottom: "0.5 solid #999",
    paddingBottom: 2,
    marginBottom: 4,
  },
  row: { marginBottom: 5 },
  label: { fontSize: 9, color: "#444" },
  value: { lineHeight: 1.4 },
  empty: { color: "#999" },
  signature: { marginTop: 28, flexDirection: "row", justifyContent: "space-between" },
  signatureBox: { width: 220, borderTop: "1 solid #111", paddingTop: 4, alignItems: "center" },
  small: { fontSize: 8, color: "#555" },
  footer: {
    position: "absolute",
    bottom: 24,
    left: 40,
    right: 40,
    fontSize: 7,
    color: "#777",
    borderTop: "0.5 solid #ddd",
    paddingTop: 4,
    flexDirection: "row",
    justifyContent: "space-between",
  },
});

export type FormDocumentRow = { label: string; value: string };
export type FormDocumentSection = { heading: string | null; rows: FormDocumentRow[] };

export type FormDocumentPdfData = {
  title: string;
  practice: {
    name: string;
    address: string;
    cui: string;
    contractNumber: string;
  };
  physician: { name: string; specialty: string; parafa: string };
  patient: { name: string; birthDate: string; cnp: string };
  consultDate: string;
  sections: FormDocumentSection[];
  issuedAt: string;
};

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("ro-RO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Europe/Bucharest",
  });

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <Text style={styles.meta}>
      {label}: {value || "—"}
    </Text>
  );
}

export function FormDocumentPdf({ data }: { data: FormDocumentPdfData }) {
  return (
    <Document title={`${data.title} — ${data.patient.name}`}>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <View style={styles.headerCol}>
            <Text style={styles.practice}>{data.practice.name}</Text>
            {data.practice.address ? <Text style={styles.meta}>{data.practice.address}</Text> : null}
            <Meta label="CUI" value={data.practice.cui} />
            <Meta label="Contract/convenție CAS nr." value={data.practice.contractNumber} />
          </View>
          <View style={styles.headerCol}>
            <Meta label="Medic" value={data.physician.name} />
            <Meta label="Specialitate" value={data.physician.specialty} />
            <Meta label="Cod parafă" value={data.physician.parafa} />
          </View>
        </View>

        <Text style={styles.title}>{data.title}</Text>

        <View style={styles.patient}>
          <Text>
            Pacient: <Text style={{ fontWeight: "bold" }}>{data.patient.name}</Text>
          </Text>
          <Meta label="Data nașterii" value={data.patient.birthDate} />
          <Meta label="CNP / cod unic de asigurare" value={data.patient.cnp} />
          <Meta label="Data consultației" value={data.consultDate} />
        </View>

        {data.sections.map((section, i) => (
          <View key={i} style={styles.section} wrap>
            {section.heading ? <Text style={styles.sectionTitle}>{section.heading}</Text> : null}
            {section.rows.map((row, j) => (
              <View key={j} style={styles.row} wrap={false}>
                <Text style={styles.label}>{row.label}</Text>
                {row.value ? (
                  row.value.split("\n").map((line, k) => (
                    <Text key={k} style={styles.value}>
                      {line || " "}
                    </Text>
                  ))
                ) : (
                  <Text style={[styles.value, styles.empty]}>—</Text>
                )}
              </View>
            ))}
          </View>
        ))}

        <View style={styles.signature} wrap={false}>
          <View>
            <Text style={styles.small}>Data: {fmtDate(data.issuedAt)}</Text>
          </View>
          <View style={styles.signatureBox}>
            <Text>{data.physician.name}</Text>
            <Text style={styles.small}>Semnătura și parafa medicului</Text>
          </View>
        </View>

        <View style={styles.footer} fixed>
          <Text>
            {data.title} · {data.patient.name}
          </Text>
          <Text render={({ pageNumber, totalPages }) => `Pagina ${pageNumber} / ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}
