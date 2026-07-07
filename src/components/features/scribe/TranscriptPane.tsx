"use client";

import * as React from "react";

// Right pane of the review surface (TASK-040): the REDACTED transcript —
// the only transcript text the review ever shows — with the focused field's
// evidence quote highlighted and scrolled into view (grounding, FR-010).

export function TranscriptPane({
  redactedText,
  highlight,
}: {
  redactedText: string;
  highlight: string | null;
}) {
  const markRef = React.useRef<HTMLElement | null>(null);

  React.useEffect(() => {
    markRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [highlight]);

  // The evidence quote can recur in the transcript; without a stored offset we
  // cannot know which occurrence the AI meant, so we mark EVERY occurrence
  // (honest grounding) rather than guess the first. The first mark is scrolled
  // into view.
  const segments = React.useMemo(() => {
    if (!highlight) return null;
    const parts: { text: string; mark: boolean }[] = [];
    let cursor = 0;
    for (
      let hit = redactedText.indexOf(highlight);
      hit !== -1 && highlight.length > 0;
      hit = redactedText.indexOf(highlight, cursor)
    ) {
      if (hit > cursor) parts.push({ text: redactedText.slice(cursor, hit), mark: false });
      parts.push({ text: highlight, mark: true });
      cursor = hit + highlight.length;
    }
    if (parts.length === 0) return null; // no occurrence — render plain
    if (cursor < redactedText.length) {
      parts.push({ text: redactedText.slice(cursor), mark: false });
    }
    return { parts, firstMarkIndex: parts.findIndex((p) => p.mark) };
  }, [redactedText, highlight]);

  return (
    <section className="flex min-h-0 flex-col border border-border-muted bg-card">
      <h2 className="border-b border-border-muted px-4 py-3 font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
        Transcriere (anonimizată)
      </h2>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 text-sm leading-relaxed text-foreground">
        {redactedText === "" ? (
          <p className="font-mono text-xs uppercase tracking-[0.04em] text-faint">
            — transcrierea nu este disponibilă —
          </p>
        ) : !segments ? (
          <p className="whitespace-pre-wrap">{redactedText}</p>
        ) : (
          <p className="whitespace-pre-wrap">
            {segments.parts.map((seg, i) => {
              if (!seg.mark) return <React.Fragment key={i}>{seg.text}</React.Fragment>;
              return (
                <mark
                  key={i}
                  ref={i === segments.firstMarkIndex ? markRef : undefined}
                  className="bg-warning-soft px-0.5 text-foreground"
                >
                  {seg.text}
                </mark>
              );
            })}
          </p>
        )}
      </div>
    </section>
  );
}
