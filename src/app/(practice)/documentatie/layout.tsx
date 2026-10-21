import { DocsShell } from "@/components/features/docs/DocsView";

// Documentație inside the practice shell (docs/plans/documentatie.md): the
// app sidebar and top bar stay; the docs add their own tree column.
export default function DocumentatieLayout({ children }: { children: React.ReactNode }) {
  return <DocsShell>{children}</DocsShell>;
}
