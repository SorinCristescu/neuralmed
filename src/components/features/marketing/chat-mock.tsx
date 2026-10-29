"use client";

import * as React from "react";
import { PhoneCall } from "lucide-react";

import { Bi } from "@/components/features/landing/primitives";
import { cn } from "@/lib/utils";

// A call transcript in a phone frame: the AI reception works on the phone
// only (ADR-0002), so this reads as a call, not a chat. Lines pop in one after
// another (data-pop stagger); the caller on the left, Recepția AI on the right.
export function ChatMock({
  lines,
  className,
}: {
  lines: { from: "patient" | "nm"; ro: string; en: string }[];
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mx-auto w-full max-w-80 rounded-[28px] border-2 border-(--lp-line) bg-(--lp-surface) p-2",
        className,
      )}
    >
      <div aria-hidden className="mx-auto mb-2 h-1.5 w-16 rounded-full bg-(--lp-line)" />
      <div className="flex items-center gap-2 border-b border-(--lp-hairline) px-2 pb-2 font-mono text-xs uppercase tracking-wider text-(--lp-muted)">
        <span aria-hidden className="flex h-6 w-6 items-center justify-center bg-(--lp-primary) text-white [&_svg]:size-3.5">
          <PhoneCall />
        </span>
        <Bi ro="Apel · Recepția AI" en="Call · AI reception" />
      </div>
      <ol className="flex flex-col gap-2 p-2 pt-3">
        {lines.map((l, i) => (
          <li
            key={i}
            data-pop
            className={cn(
              "max-w-[88%] px-3 py-2 font-mono text-[13px] leading-snug",
              l.from === "nm"
                ? "self-end bg-(--lp-primary) text-white"
                : "self-start bg-(--lp-panel) text-(--lp-ink)",
            )}
          >
            <span className="sr-only">
              {l.from === "nm" ? "Recepția AI: " : "Pacient: "}
            </span>
            <Bi ro={l.ro} en={l.en} />
          </li>
        ))}
      </ol>
    </div>
  );
}
