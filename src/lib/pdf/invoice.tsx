import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";

import type { InvoicePdfData } from "@/features/billing/server/invoiceViews";

// Invoice PDF letterhead (TASK-067). Practice header, invoice number/date,
// service lines, total. Rendered server-side only.

const styles = StyleSheet.create({
  page: { padding: 48, fontSize: 11, fontFamily: "Helvetica", color: "#111" },
  letterhead: { borderBottom: "2 solid #111", paddingBottom: 12, marginBottom: 24 },
  practice: { fontSize: 16, fontFamily: "Helvetica-Bold" },
  sub: { fontSize: 9, color: "#555", marginTop: 2 },
  title: { fontSize: 13, fontFamily: "Helvetica-Bold", marginBottom: 4, textTransform: "uppercase", letterSpacing: 1 },
  meta: { flexDirection: "row", justifyContent: "space-between", marginBottom: 20 },
  label: { fontSize: 8, color: "#555", textTransform: "uppercase", letterSpacing: 0.5 },
  value: { marginTop: 2 },
  th: { flexDirection: "row", borderBottom: "1 solid #111", paddingBottom: 6, marginBottom: 4 },
  row: { flexDirection: "row", borderBottom: "1 solid #eee", paddingVertical: 6 },
  cDesc: { flex: 1 },
  cQty: { width: 40, textAlign: "right" },
  cUnit: { width: 90, textAlign: "right" },
  cAmt: { width: 90, textAlign: "right" },
  totalRow: { flexDirection: "row", justifyContent: "flex-end", marginTop: 16 },
  totalLabel: { fontSize: 8, color: "#555", textTransform: "uppercase", letterSpacing: 0.5, marginRight: 12, alignSelf: "center" },
  totalVal: { fontSize: 15, fontFamily: "Helvetica-Bold" },
  footer: { position: "absolute", bottom: 36, left: 48, right: 48, fontSize: 8, color: "#777", borderTop: "1 solid #ddd", paddingTop: 8 },
});

const money = (cents: number, currency: string) =>
  `${(cents / 100).toLocaleString("ro-RO", { minimumFractionDigits: 2 })} ${currency}`;

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("ro-RO", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Bucharest",
  });

export function InvoicePdf({ data }: { data: InvoicePdfData }) {
  return (
    <Document title={`Factură ${data.number}`}>
      <Page size="A4" style={styles.page}>
        <View style={styles.letterhead}>
          <Text style={styles.practice}>{data.practiceName}</Text>
          <Text style={styles.sub}>Document generat prin NeuralMed</Text>
        </View>

        <Text style={styles.title}>Factură</Text>
        <View style={styles.meta}>
          <View>
            <Text style={styles.label}>Serie / număr</Text>
            <Text style={styles.value}>{data.number}</Text>
          </View>
          <View>
            <Text style={styles.label}>Data</Text>
            <Text style={styles.value}>
              {fmtDate(data.issuedAt ?? data.createdAt)}
            </Text>
          </View>
        </View>

        <View style={styles.th}>
          <Text style={styles.cDesc}>Descriere</Text>
          <Text style={styles.cQty}>Cant.</Text>
          <Text style={styles.cUnit}>Preț unitar</Text>
          <Text style={styles.cAmt}>Valoare</Text>
        </View>
        {data.lines.map((l, i) => (
          <View key={i} style={styles.row} wrap={false}>
            <Text style={styles.cDesc}>{l.description}</Text>
            <Text style={styles.cQty}>{l.qty}</Text>
            <Text style={styles.cUnit}>{money(l.unit_cents, data.currency)}</Text>
            <Text style={styles.cAmt}>{money(l.unit_cents * l.qty, data.currency)}</Text>
          </View>
        ))}

        <View style={styles.totalRow}>
          <Text style={styles.totalLabel}>Total</Text>
          <Text style={styles.totalVal}>{money(data.totalCents, data.currency)}</Text>
        </View>

        <Text style={styles.footer}>
          Factură generată din vizite confirmate. Pentru clarificări,
          contactați cabinetul.
        </Text>
      </Page>
    </Document>
  );
}
