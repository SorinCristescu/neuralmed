import { DocsShell } from "@/components/features/docs/DocsView";
import { DOCS_BASE_URL } from "@/lib/docs/source";

// Documentație inside the practice shell (docs/plans/documentatie.md): the
// app sidebar and top bar stay; the docs add their own tree column.
export default function DocumentatieLayout({ children }: { children: React.ReactNode }) {
  return <DocsShell base={DOCS_BASE_URL}>{children}</DocsShell>;
}
