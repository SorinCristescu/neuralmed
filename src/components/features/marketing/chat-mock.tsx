"use client";

import * as React from "react";

import { Bi } from "@/components/features/landing/primitives";
import { cn } from "@/lib/utils";

// A phone-framed WhatsApp-style thread: bubbles pop in one after another
// (data-pop stagger). Patient on the left, NeuralMed on the right in indigo.
export function ChatMock({
  lines,
  className,
}: {
  lines: { from: "patient" | "nm"; ro: string; en: string; time?: string }[];
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mx-auto w-full max-w-72 rounded-[28px] border-2 border-(--lp-line) bg-(--lp-surface) p-2",
        className,
      )}
    >
      <div className="mx-auto mb-2 h-1.5 w-16 rounded-full bg-(--lp-line)" />
      <div className="flex items-center gap-2 border-b border-(--lp-hairline) px-2 pb-2 font-mono text-[10px] uppercase tracking-wider text-(--lp-muted)">
        <span className="h-5 w-5 bg-(--lp-primary)" />
        NeuralMed · <Bi ro="Cabinet" en="Practice" />
      </div>
      <ol className="flex flex-col gap-2 p-2 pt-3">
        {lines.map((l, i) => (
          <li
            key={i}
            data-pop
            className={cn(
              "max-w-[85%] px-3 py-2 font-mono text-[11.5px] leading-snug",
              l.from === "nm"
                ? "self-end bg-(--lp-primary) text-white"
                : "self-start bg-(--lp-panel) text-(--lp-ink)",
            )}
          >
            <Bi ro={l.ro} en={l.en} />
            {l.time && (
              <span className="mt-1 block text-right text-[9px] opacity-70">{l.time}</span>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
