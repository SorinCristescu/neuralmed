"use client";

import * as React from "react";
import { FileText, Image as ImageIcon, Trash2, Upload } from "lucide-react";

import {
  addLabResult,
  confirmLabResult,
  deleteLabDocument,
  searchLabTests,
  uploadLabDocument,
} from "@/features/lab/server/actions";
import type { LabDocumentView } from "@/features/lab/server/documents";
import type { LabResultView } from "@/features/lab/server/results";
import { NMButton } from "@/components/nm/button";
import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogFooter,
  NMDialogHeader,
  NMDialogTitle,
} from "@/components/nm/dialog";
import { NMInput, NMLabel } from "@/components/nm/input";
import { PdfViewer } from "@/components/features/lab/PdfViewer";
import { Hint } from "@/components/ui/hint";
import { LAB_NOTICE_IN_PORTAL_RO } from "@/features/portal/comesInPortal";
import { notify } from "@/lib/toast";

// Lab results on the patient record (W2 + TASK-094). Entry is manual v1;
// each value is confirmed INDIVIDUALLY (🔴). The patient is not told the
// results are ready until the portal (no WhatsApp, ADR-0002).
// Deliberately absent: any normal/abnormal styling — the range is shown
// exactly as the issuing lab printed it, judgment stays with the physician.
//
// Below the values: uploaded documents (0056) — the lab's own PDF or a photo
// of the printed sheet, stored as-is and opened inline in a new tab. v1 is
// deliberately store-and-view only; no extraction of values from the file.

const dateRo = (iso: string) =>
  new Date(iso).toLocaleDateString("ro-RO", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Bucharest",
  });

const sizeRo = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;

function LabDocuments({
  patientId,
  initialDocuments,
}: {
  patientId: string;
  initialDocuments: LabDocumentView[];
}) {
  const [documents, setDocuments] = React.useState(initialDocuments);
  const [uploading, setUploading] = React.useState(false);
  // The document being viewed in-app; null = viewer closed.
  const [viewing, setViewing] = React.useState<LabDocumentView | null>(null);
  // The document awaiting delete confirmation; null = no dialog.
  const [deleting, setDeleting] = React.useState<LabDocumentView | null>(null);
  const [deleteBusy, setDeleteBusy] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement>(null);

  const docUrl = (d: LabDocumentView) =>
    `/patients/${patientId}/lab-documents/${d.id}`;

  async function handleDelete() {
    if (!deleting || deleteBusy) return;
    setDeleteBusy(true);
    try {
      const result = await deleteLabDocument({ documentId: deleting.id });
      if (!result.ok) return void notify.error(result.error.message);
      setDocuments(documents.filter((d) => d.id !== deleting.id));
      setDeleting(null);
      notify.success("Documentul a fost șters.");
    } catch {
      notify.error("Documentul nu a putut fi șters.");
    } finally {
      setDeleteBusy(false);
    }
  }

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Same picker can be reused for the same file twice in a row.
    e.target.value = "";
    if (!file || uploading) return;
    if (file.size > 10 * 1024 * 1024) {
      return void notify.error("Fișierul depășește limita de 10 MB.");
    }
    setUploading(true);
    try {
      const formData = new FormData();
      formData.set("patientId", patientId);
      formData.set("file", file);
      const result = await uploadLabDocument(formData);
      if (!result.ok) return void notify.error(result.error.message);
      setDocuments([result.document, ...documents]);
      notify.success("Documentul a fost încărcat.");
    } catch {
      notify.error("Documentul nu a putut fi încărcat.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <section className="grid content-start gap-4 border border-border-muted bg-card p-6">
      <div className="flex items-start justify-between gap-4">
        <div className="grid gap-1">
          <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
            Documente
          </h2>
          <p className="text-sm text-muted-foreground">
            Buletinul de analize ca fișier — PDF de la laborator sau o
            fotografie a foii. Se păstrează ca atare și se deschide într-un tab
            nou.
          </p>
        </div>
        <NMButton
          size="sm"
          variant="ghost"
          disabled={uploading}
          onClick={() => fileRef.current?.click()}
          hint="PDF sau fotografie a buletinului; se păstrează ca atare în fișă"
        >
          <Upload aria-hidden />
          {uploading ? "Se încarcă…" : "Încarcă document"}
        </NMButton>
        <input
          ref={fileRef}
          type="file"
          // The server decides by magic bytes; this only pre-filters the picker.
          accept="application/pdf,image/jpeg,image/png,image/webp"
          className="sr-only"
          onChange={handleFile}
        />
      </div>

      {documents.length === 0 ? (
        <p className="text-sm text-faint">
          Niciun document încărcat — apar aici după prima încărcare.
        </p>
      ) : (
        <ul className="grid gap-px border border-border-muted bg-border-muted">
          {documents.map((d) => (
            <li
              key={d.id}
              className="flex flex-wrap items-center justify-between gap-2 bg-card p-3"
            >
              <div className="flex min-w-0 items-center gap-3">
                {d.contentType === "application/pdf" ? (
                  <FileText
                    aria-hidden
                    className="size-4 shrink-0 text-muted-foreground"
                  />
                ) : (
                  <ImageIcon
                    aria-hidden
                    className="size-4 shrink-0 text-muted-foreground"
                  />
                )}
                <div className="grid min-w-0 gap-0.5">
                  <p className="truncate text-sm">{d.fileName}</p>
                  <p className="font-mono text-[11px] text-faint">
                    {dateRo(d.createdAt)} · {sizeRo(d.byteSize)}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <NMButton
                  size="sm"
                  variant="ghost"
                  onClick={() => setViewing(d)}
                  hint="Vedeți documentul așa cum a fost încărcat"
                >
                  Vezi
                </NMButton>
                <Hint text="Șterge documentul; valorile deja extrase rămân în fișă" side="left">
                  <button
                    type="button"
                    onClick={() => setDeleting(d)}
                    aria-label={`Șterge ${d.fileName}`}
                    className="flex size-7 items-center justify-center text-faint transition-colors hover:text-destructive"
                  >
                    <Trash2 aria-hidden className="size-4" />
                  </button>
                </Hint>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Delete confirmation — a stored medical document deserves one Sigur?,
          but not the type-to-confirm ceremony of account deletion. */}
      <NMDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
      >
        {deleting && (
          <NMDialogContent>
            <NMDialogHeader>
              <NMDialogTitle>Ștergeți documentul?</NMDialogTitle>
              <NMDialogDescription>
                „{deleting.fileName}&rdquo; se șterge definitiv. Valorile de
                analize deja extrase sau confirmate rămân în fișă.
              </NMDialogDescription>
            </NMDialogHeader>
            <NMDialogFooter closeSize="sm" closeDisabled={deleteBusy}>
              <NMButton
                type="button"
                variant="danger"
                size="sm"
                disabled={deleteBusy}
                onClick={handleDelete}
                hint="Documentul se șterge definitiv; valorile deja extrase rămân"
              >
                {deleteBusy ? "Se șterge…" : "Șterge documentul"}
              </NMButton>
            </NMDialogFooter>
          </NMDialogContent>
        )}
      </NMDialog>

      {/* In-app viewer: the same serving route, rendered inside a wide dialog
          instead of a browser tab — an <img> for photos, an <iframe> for PDFs
          (the browser's built-in viewer, no PDF library needed). */}
      <NMDialog
        open={viewing !== null}
        onOpenChange={(open) => {
          if (!open) setViewing(null);
        }}
      >
        {viewing && (
          <NMDialogContent className="h-[88vh] grid-rows-[auto_1fr] sm:w-full sm:max-w-[min(64rem,92vw)]">
            <NMDialogHeader>
              <NMDialogTitle className="truncate pr-8">
                {viewing.fileName}
              </NMDialogTitle>
              <NMDialogDescription>
                {dateRo(viewing.createdAt)} · {sizeRo(viewing.byteSize)}
              </NMDialogDescription>
            </NMDialogHeader>
            {viewing.contentType === "application/pdf" ? (
              // pdf.js, not an <iframe>: the browser plugin is a user
              // preference ("Download PDFs" shows a placeholder instead), and
              // the viewer must work for everyone.
              <PdfViewer url={docUrl(viewing)} />
            ) : (
              <div className="h-full w-full overflow-auto border border-border-muted bg-ink/5">
                {/* eslint-disable-next-line @next/next/no-img-element -- the
                    bytes come from our authed route; next/image cannot
                    optimize a cookie-gated dynamic response. */}
                <img
                  src={docUrl(viewing)}
                  alt={viewing.fileName}
                  className="mx-auto max-w-full"
                />
              </div>
            )}
          </NMDialogContent>
        )}
      </NMDialog>
    </section>
  );
}

export function LabResultsPanel({
  patientId,
  initialResults,
  initialDocuments,
}: {
  patientId: string;
  initialResults: LabResultView[];
  initialDocuments: LabDocumentView[];
}) {
  const [results, setResults] = React.useState(initialResults);
  const [adding, setAdding] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const [form, setForm] = React.useState({
    labTestRef: null as string | null,
    testName: "",
    performedByLab: "",
    collectedAt: new Date().toISOString().slice(0, 10),
    valueText: "",
    unit: "",
    referenceRange: "",
  });
  const [hits, setHits] = React.useState<
    { id: string; name: string; category: string | null }[]
  >([]);

  async function handleSearch(q: string) {
    setForm((f) => ({ ...f, testName: q, labTestRef: null }));
    if (q.trim().length < 2) return setHits([]);
    const result = await searchLabTests({ q });
    setHits(result.ok ? result.hits : []);
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const result = await addLabResult({
        patientId,
        labTestRef: form.labTestRef,
        testName: form.testName,
        performedByLab: form.performedByLab,
        collectedAt: form.collectedAt,
        valueText: form.valueText,
        unit: form.unit || null,
        referenceRange: form.referenceRange || null,
        note: null,
      });
      if (!result.ok) return void notify.error(result.error.message);
      setResults([
        {
          id: result.data.resultId,
          testName: form.testName,
          performedByLab: form.performedByLab,
          collectedAt: form.collectedAt,
          valueText: form.valueText,
          unit: form.unit || null,
          referenceRange: form.referenceRange || null,
          note: null,
          status: "draft",
          confirmedAt: null,
        },
        ...results,
      ]);
      setForm({
        labTestRef: null,
        testName: "",
        performedByLab: form.performedByLab,
        collectedAt: form.collectedAt,
        valueText: "",
        unit: "",
        referenceRange: "",
      });
      setHits([]);
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirm(id: string) {
    if (busy) return;
    setBusy(true);
    try {
      const result = await confirmLabResult({ resultId: id });
      if (!result.ok) return void notify.error(result.error.message);
      setResults(
        results.map((r) =>
          r.id === id
            ? {
                ...r,
                status: "confirmed",
                confirmedAt: new Date().toISOString(),
              }
            : r,
        ),
      );
      notify.success("Rezultat confirmat.");
    } finally {
      setBusy(false);
    }
  }

  return (
    // Two equal columns: measured values left, uploaded documents right.
    // items-start so a long list on one side does not stretch the other.
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <section className="grid content-start gap-4 border border-border-muted bg-card p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="grid gap-1">
            <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
              Analize de laborator
            </h2>
            <p className="text-sm text-muted-foreground">
              Valorile și intervalele de referință se înregistrează exact cum
              apar pe buletinul laboratorului. Confirmarea fiecărei valori vă
              aparține.
            </p>
          </div>
          <NMButton
            size="sm"
            variant="ghost"
            onClick={() => setAdding(!adding)}
            hint={
              adding
                ? "Renunțați la rezultatul început"
                : "Înregistrați o valoare de pe buletin; rămâne schiță până o confirmați"
            }
          >
            {adding ? "Închide" : "Adaugă rezultat"}
          </NMButton>
        </div>

        {adding && (
          <form
            onSubmit={handleAdd}
            className="grid gap-3 border border-border-muted p-4"
          >
            <div className="relative grid gap-1">
              <NMLabel htmlFor="lab-test">
                Analiza (caută în catalog sau scrie liber)
              </NMLabel>
              <NMInput
                id="lab-test"
                value={form.testName}
                onChange={(e) => handleSearch(e.target.value)}
                placeholder="ex.: Hemoleucogramă"
                autoComplete="off"
              />
              {hits.length > 0 && (
                <ul className="absolute top-full z-10 mt-1 w-full border border-border bg-card shadow-sm">
                  {hits.map((hit) => (
                    <li key={hit.id}>
                      <Hint text="Alegeți analiza din nomenclator" side="right">
                        <button
                          type="button"
                          className="w-full px-3 py-2 text-left text-sm hover:bg-primary hover:text-white"
                          onClick={() => {
                            setForm((f) => ({
                              ...f,
                              labTestRef: hit.id,
                              testName: hit.name,
                            }));
                            setHits([]);
                          }}
                        >
                          {hit.name}
                          {hit.category && (
                            <span className="text-xs opacity-70">
                              {" "}
                              · {hit.category}
                            </span>
                          )}
                        </button>
                      </Hint>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1">
                <NMLabel htmlFor="lab-lab">Laboratorul emitent</NMLabel>
                <NMInput
                  id="lab-lab"
                  value={form.performedByLab}
                  onChange={(e) =>
                    setForm({ ...form, performedByLab: e.target.value })
                  }
                  placeholder="ex.: Synevo"
                />
              </div>
              <div className="grid gap-1">
                <NMLabel htmlFor="lab-date">Data recoltării</NMLabel>
                <NMInput
                  id="lab-date"
                  type="date"
                  value={form.collectedAt}
                  onChange={(e) =>
                    setForm({ ...form, collectedAt: e.target.value })
                  }
                />
              </div>
              <div className="grid gap-1">
                <NMLabel htmlFor="lab-value">Valoare (ca pe buletin)</NMLabel>
                <NMInput
                  id="lab-value"
                  value={form.valueText}
                  onChange={(e) =>
                    setForm({ ...form, valueText: e.target.value })
                  }
                />
              </div>
              <div className="grid gap-1">
                <NMLabel htmlFor="lab-unit">Unitate</NMLabel>
                <NMInput
                  id="lab-unit"
                  value={form.unit}
                  onChange={(e) => setForm({ ...form, unit: e.target.value })}
                  placeholder="ex.: mg/dL"
                />
              </div>
              <div className="grid gap-1 sm:col-span-2">
                <NMLabel htmlFor="lab-range">
                  Interval de referință (exact cum îl dă laboratorul)
                </NMLabel>
                <NMInput
                  id="lab-range"
                  value={form.referenceRange}
                  onChange={(e) =>
                    setForm({ ...form, referenceRange: e.target.value })
                  }
                  placeholder="ex.: 4.0 – 10.0"
                />
              </div>
            </div>
            <div>
              <NMButton
                type="submit"
                disabled={
                  busy ||
                  !form.testName.trim() ||
                  !form.valueText.trim() ||
                  form.performedByLab.trim().length < 2
                }
                hint="Valoarea intră în fișă ca schiță; o confirmați după aceea"
                disabledHint={busy ? "Se salvează…" : "Completați analiza, valoarea și laboratorul"}
              >
                {busy ? "Se salvează…" : "Salvează ca schiță"}
              </NMButton>
            </div>
          </form>
        )}

        {results.length === 0 ? (
          <p className="text-sm text-faint">
            Niciun rezultat înregistrat — apar aici după prima introducere.
          </p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground" data-doc="anunt-in-portal">
              {LAB_NOTICE_IN_PORTAL_RO}
            </p>
            <ul className="grid gap-px border border-border-muted bg-border-muted">
              {results.map((r) => (
                <li
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 bg-card p-3"
                >
                  <div className="grid gap-0.5">
                    <p className="text-sm">
                      {r.testName}:{" "}
                      <span className="font-medium">
                        {r.valueText}
                        {r.unit ? ` ${r.unit}` : ""}
                      </span>
                      {r.referenceRange && (
                        <span className="text-muted-foreground">
                          {" "}
                          (referință: {r.referenceRange})
                        </span>
                      )}
                    </p>
                    <p className="font-mono text-[11px] text-faint">
                      {r.collectedAt} · {r.performedByLab}
                    </p>
                  </div>
                  {r.status === "draft" ? (
                    <NMButton
                      size="sm"
                      onClick={() => handleConfirm(r.id)}
                      disabled={busy}
                      hint="Confirmați că valoarea e corectă, exact ca pe buletin"
                    >
                      Confirmă valoarea
                    </NMButton>
                  ) : (
                    <span className="font-mono text-[11px] uppercase text-muted-foreground">
                      confirmat
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <LabDocuments patientId={patientId} initialDocuments={initialDocuments} />
    </div>
  );
}
