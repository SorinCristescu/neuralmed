// Generate and upload the demo cabinets' shared PDFs (docs/plans/cabinet-demo.md
// §Step 5): every lab report and issued document the blueprint references, at
// the stable paths from demoStaticFiles(). Run once per DEMO_SEED_VERSION.
//
//   NEXT_PUBLIC_SUPABASE_URL=<demo project> SUPABASE_SECRET_KEY=<demo key> \
//     node --import tsx scripts/demo/upload-static-files.ts [--dry-run]
//
// The files are simple placeholders clearly marked as fictional: enough for
// "Descarcă" to open a real PDF in the demo. Refuses a production project.

import { createElement as h } from "react";

import { Document, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { createClient } from "@supabase/supabase-js";

import { assertDemoDatabase } from "../../src/lib/demo/mode";
import { demoStaticFiles } from "../../src/lib/demo/files";

const BUCKET = "lab-documents"; // where tier2.lab_documents.storage_path lives
const dryRun = process.argv.includes("--dry-run");

const styles = StyleSheet.create({
  page: { padding: 48, fontSize: 11, fontFamily: "Helvetica" },
  banner: { borderWidth: 1, borderColor: "#4A6AF6", padding: 8, marginBottom: 24, color: "#4A6AF6" },
  title: { fontSize: 16, marginBottom: 12 },
  muted: { color: "#666666", marginTop: 8 },
});

function pdf(title: string) {
  return h(
    Document,
    { title, author: "NeuralMed (demo)" },
    h(
      Page,
      { size: "A4", style: styles.page },
      h(View, { style: styles.banner }, h(Text, null, "DOCUMENT FICTIV · CABINET DEMO NEURALMED")),
      h(Text, { style: styles.title }, title),
      h(
        Text,
        null,
        "Acest document face parte din cabinetul demo NeuralMed. Pacientul, valorile și semnăturile sunt fictive.",
      ),
      h(Text, { style: styles.muted }, "Nu are valoare medicală sau legală."),
    ),
  );
}

async function main() {
  // Strip diacritics: the built-in Helvetica has no glyphs for ș/ț.
  const plain = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
  const files = demoStaticFiles();
  console.log(`${files.length} files`);
  if (dryRun) {
    for (const f of files.slice(0, 5)) console.log(`  ${f.path}  ${f.title}`);
    return;
  }
  assertDemoDatabase({ ...process.env, DEMO_MODE: "1" });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY (demo project).");
  const supabase = createClient(url, key, { auth: { persistSession: false } });
  await supabase.storage.createBucket(BUCKET, { public: false }).catch(() => undefined);
  for (const f of files) {
    const buf = await renderToBuffer(pdf(plain(f.title)));
    const { error } = await supabase.storage
      .from(BUCKET)
      .upload(f.path, buf, { contentType: "application/pdf", upsert: true });
    if (error) throw new Error(`${f.path}: ${error.message}`);
    process.stdout.write(".");
  }
  console.log("\ndone");
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
