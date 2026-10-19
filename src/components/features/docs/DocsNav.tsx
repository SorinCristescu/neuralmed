"use client";

import * as React from "react";
import { BookOpen, PanelLeft } from "lucide-react";
import type * as PageTree from "fumadocs-core/page-tree";

import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

import { DocsSearch } from "./DocsSearch";
import { DocsTree } from "./DocsTree";

// The docs' own column beside the app sidebar: search + the reader's tree.
// Below lg the column folds into a "Cuprins" sheet so the article keeps the
// width.

function Column({
  tree,
  basePath,
  onNavigate,
}: {
  tree: PageTree.Root;
  basePath: string;
  onNavigate?: () => void;
}) {
  return (
    <div className="grid gap-4">
      <p className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
        <BookOpen aria-hidden className="size-3.5" />
        Documentație
      </p>
      <DocsSearch basePath={basePath} onNavigate={onNavigate} />
      <DocsTree tree={tree} onNavigate={onNavigate} />
    </div>
  );
}

export function DocsSidebar({ tree, basePath }: { tree: PageTree.Root; basePath: string }) {
  return (
    <aside className="hidden w-72 shrink-0 overflow-y-auto border-r border-border-muted px-3 py-6 lg:block">
      <Column tree={tree} basePath={basePath} />
    </aside>
  );
}

export function DocsMobileNav({ tree, basePath }: { tree: PageTree.Root; basePath: string }) {
  const [open, setOpen] = React.useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <button
          type="button"
          className="flex h-9 items-center gap-2 border border-border-muted px-3 font-mono text-xs font-medium uppercase tracking-[0.04em] lg:hidden"
        >
          <PanelLeft aria-hidden className="size-4" />
          Cuprins
        </button>
      </SheetTrigger>
      <SheetContent side="left" className="w-80 overflow-y-auto rounded-none px-3 py-6 shadow-none">
        <SheetTitle className="sr-only">Cuprinsul documentației</SheetTitle>
        <Column tree={tree} basePath={basePath} onNavigate={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  );
}
