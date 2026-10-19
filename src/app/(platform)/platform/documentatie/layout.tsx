import { DocsShell } from "@/components/features/docs/DocsView";
import { PLATFORM_DOCS_BASE_URL } from "@/lib/docs/reader";

// The same Documentație for platform staff, inside the platform shell. Staff
// support every cabinet, so they read every section, the platform one too.
export default function PlatformDocumentatieLayout({ children }: { children: React.ReactNode }) {
  return <DocsShell base={PLATFORM_DOCS_BASE_URL}>{children}</DocsShell>;
}
