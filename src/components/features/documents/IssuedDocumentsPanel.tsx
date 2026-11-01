import type { IssuedDocument } from "@/features/documents/server/issued";
import { formatAppTime } from "@/lib/datetime";
import { Hint } from "@/components/ui/hint";

// The patient's issued documents (W7 UI, plan phase B). Server component —
// rendered on the server and handed to PatientTabs as a ReactNode prop, the
// house pattern that keeps clinical data out of the client bundle.
//
// ⚠️ ISSUED DOCUMENTS ONLY. tier2.lab_documents holds seven kinds since 0067;
// this panel is titled "what we issued", so a patient's own upload appearing
// here would be a lie about provenance. The read fn filters on
// kind='issued_document' and the panel does not filter again — one place.

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function IssuedDocumentsPanel({
  documents,
}: {
  documents: IssuedDocument[];
}) {
  if (documents.length === 0) {
    return (
      <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
        Niciun document emis încă.
      </p>
    );
  }

  return (
    <ul className="grid gap-px border border-border-muted bg-border-muted">
      {documents.map((d) => (
        <li
          key={d.id}
          className="flex flex-wrap items-center justify-between gap-4 bg-card p-4"
        >
          <span className="grid min-w-0 gap-1">
            <span className="truncate font-mono text-sm">{d.title}</span>
            <span className="font-mono text-xs uppercase tracking-[0.04em] text-faint">
              {formatAppTime(d.issuedAt, "dd.MM.yyyy HH:mm")} · {formatSize(d.byteSize)}
            </span>
          </span>

          {/* The content hash is what makes an issued PDF provable as
              unmodified since issue — surfaced, abbreviated, because a
              physician asked "is this the document we gave them" needs
              something to compare rather than a reassurance. */}
          {d.sha256 ? (
            <Hint
              text={
                <span className="grid gap-1">
                  <span>Amprenta documentului: arată că PDF-ul nu s-a schimbat de la emitere.</span>
                  <span className="break-all font-mono text-[11px]">SHA-256: {d.sha256}</span>
                </span>
              }
              side="left"
            >
              <span className="shrink-0 font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                <span aria-hidden>{d.sha256.slice(0, 12)}</span>
                {/* The full value, for a screen reader and for copying out of
                    the page; the hint shows it on hover. */}
                <span className="sr-only">SHA-256: {d.sha256}</span>
              </span>
            </Hint>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
