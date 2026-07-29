"use client";

import * as React from "react";

// In-app PDF rendering via pdf.js, pages drawn onto canvases. This exists
// because the browser's own PDF plugin is a USER PREFERENCE: with Chrome's
// "Download PDFs" setting on, an <iframe>/<embed> never renders — it shows a
// download placeholder regardless of headers. Drawing the pages ourselves is
// the only path that works for every member of the practice, whatever their
// browser settings.
//
// pdfjs-dist is imported dynamically INSIDE the effect: it lands in its own
// chunk, paid only when a document is actually opened — the patient record
// itself never carries it.

export function PdfViewer({ url }: { url: string }) {
  const hostRef = React.useRef<HTMLDivElement>(null);
  const [state, setState] = React.useState<"loading" | "ready" | "error">(
    "loading",
  );

  React.useEffect(() => {
    let cancelled = false;
    const host = hostRef.current;
    if (!host) return;
    host.replaceChildren();
    setState("loading");

    void (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        // The worker ships as a module asset; new URL() lets the bundler
        // emit and fingerprint it — no manual /public copy to drift.
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          "pdfjs-dist/build/pdf.worker.min.mjs",
          import.meta.url,
        ).toString();

        // destroy() lives on the loading TASK, not the document proxy.
        const task = pdfjs.getDocument({ url });
        const doc = await task.promise;
        if (cancelled) return void task.destroy();

        for (let n = 1; n <= doc.numPages; n++) {
          const page = await doc.getPage(n);
          if (cancelled) break;
          // Fit the container's width; render at devicePixelRatio for crisp
          // text, display at CSS size.
          const base = page.getViewport({ scale: 1 });
          const cssScale = Math.min((host.clientWidth - 2) / base.width, 2.5);
          const dpr = window.devicePixelRatio || 1;
          const viewport = page.getViewport({ scale: cssScale * dpr });

          const canvas = document.createElement("canvas");
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          canvas.style.width = `${viewport.width / dpr}px`;
          canvas.style.height = `${viewport.height / dpr}px`;
          canvas.className = "mx-auto mb-3 block bg-white shadow-sm";
          host.appendChild(canvas);

          const ctx = canvas.getContext("2d");
          if (!ctx) continue;
          await page.render({ canvas, canvasContext: ctx, viewport }).promise;
        }
        if (!cancelled) setState("ready");
        void task.destroy();
      } catch (err) {
        console.error(
          "[lab-docs] pdf render failed:",
          err instanceof Error ? err.message : err,
        );
        if (!cancelled) setState("error");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [url]);

  return (
    <div className="h-full w-full overflow-auto border border-border-muted bg-ink/5 p-3">
      {state === "loading" && (
        <p className="p-4 text-center font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
          Se încarcă documentul…
        </p>
      )}
      {state === "error" && (
        <p className="p-4 text-center text-sm text-muted-foreground">
          Documentul nu a putut fi afișat.{" "}
          <a href={url} className="underline" target="_blank" rel="noreferrer">
            Deschideți-l în browser.
          </a>
        </p>
      )}
      <div ref={hostRef} />
    </div>
  );
}
