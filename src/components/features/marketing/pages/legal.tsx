"use client";

import * as React from "react";
import Link from "next/link";

import { Bi } from "@/components/features/landing/primitives";
import { cn } from "@/lib/utils";
import { LEGAL_DRAFT, LEGAL_VERSION } from "../legal-content/company";
import type { Block, LegalDoc } from "../legal-content/types";
import { MotionRoot } from "../motion";
import { BODY, CAPTION, H3, PageHero, SMALL } from "../primitives";

// One layout for the three legal pages. The text lives in legal-content/,
// so counsel can edit it without touching this file. Long-form reading:
// only the hero animates, the body stays still.

function BlockView({ block }: { block: Block }) {
  if ("p" in block) {
    return (
      <p className={cn(BODY, "max-w-180 text-(--lp-soft)")}>
        <Bi {...block.p} />
      </p>
    );
  }
  if ("list" in block) {
    return (
      <ul className={cn(BODY, "max-w-180 list-disc space-y-2 pl-5 text-(--lp-soft)")}>
        {block.list.map((item, i) => (
          <li key={i}>
            <Bi {...item} />
          </li>
        ))}
      </ul>
    );
  }
  if ("links" in block) {
    return (
      <ul className="flex flex-wrap gap-x-6 gap-y-2">
        {block.links.map((l) => (
          <li key={l.href}>
            <Link href={l.href} className={cn(SMALL, "text-(--lp-primary) underline underline-offset-4")}>
              <Bi {...l.label} />
            </Link>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <div className="min-w-0 overflow-x-auto border border-(--lp-hairline)">
      <table className={cn(SMALL, "w-full min-w-160 border-collapse text-left")}>
        <thead className="bg-(--lp-panel)">
          <tr>
            {block.table.head.map((h, i) => (
              <th key={i} scope="col" className="border-b border-(--lp-hairline) px-4 py-3 align-bottom font-medium text-(--lp-ink)">
                <Bi {...h} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.table.rows.map((row, r) => (
            <tr key={r} className="border-b border-(--lp-hairline) last:border-b-0">
              {row.map((cell, c) => (
                <td key={c} className={cn("px-4 py-3 align-top", c === 0 ? "text-(--lp-ink)" : "text-(--lp-soft)")}>
                  <Bi {...cell} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function LegalPage({ doc }: { doc: LegalDoc }) {
  return (
    <>
      <MotionRoot>
        <PageHero chip={{ number: "§", ...doc.chip }} title={doc.title} lead={doc.lead} />
      </MotionRoot>

      <div className="mx-auto max-w-300 px-8 pb-28">
        <div className="mb-12 flex flex-col gap-4">
          <p className={CAPTION}>
            <Bi
              ro={`Versiunea ${LEGAL_VERSION.version} · actualizată la ${LEGAL_VERSION.updated}`}
              en={`Version ${LEGAL_VERSION.version} · updated ${LEGAL_VERSION.updated}`}
            />
          </p>
          {LEGAL_DRAFT && (
            <p role="note" className={cn(SMALL, "max-w-180 border-l-2 border-(--lp-primary) bg-(--lp-panel) px-4 py-3 text-(--lp-ink)")}>
              <Bi
                ro="Ciornă — în curs de verificare juridică. Textul final poate diferi."
                en="Draft — under legal review. The final text may differ."
              />
            </p>
          )}
        </div>

        <div className="grid gap-12 lg:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
          <nav aria-label="Cuprins" className="lg:sticky lg:top-28 lg:self-start">
            <p className={cn(CAPTION, "mb-3")}>
              <Bi ro="Cuprins" en="Contents" />
            </p>
            <ol className="flex flex-col gap-2">
              {doc.sections.map((s) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} className={cn(SMALL, "text-(--lp-soft) hover:text-(--lp-ink) hover:underline")}>
                    <Bi {...s.title} />
                  </a>
                </li>
              ))}
            </ol>
          </nav>

          <div className="flex min-w-0 flex-col gap-14">
            {doc.sections.map((s) => (
              <section key={s.id} id={s.id} className="flex min-w-0 scroll-mt-28 flex-col gap-5">
                <h2 className={H3}>
                  <Bi {...s.title} />
                </h2>
                {s.blocks.map((b, i) => (
                  <BlockView key={i} block={b} />
                ))}
              </section>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
