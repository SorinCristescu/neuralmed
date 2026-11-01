"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight } from "lucide-react";
import type * as PageTree from "fumadocs-core/page-tree";

import { cn } from "@/lib/utils";
import { Hint } from "@/components/ui/hint";

// The Documentație tree (docs/plans/documentatie.md §6): the reader's
// role-filtered page tree as nested links. DS styling: flat, no radius, the
// active page in indigo with a left rule. A folder opens when it holds the
// current page, or when meta.json marks it defaultOpen.

function containsUrl(node: PageTree.Node, url: string): boolean {
  if (node.type === "page") return node.url === url;
  if (node.type === "folder") {
    return node.index?.url === url || node.children.some((c) => containsUrl(c, url));
  }
  return false;
}

const rowClass =
  "flex w-full min-w-0 items-center gap-2 border-l-2 py-1.5 pr-2 text-left text-[13px] leading-snug transition-colors duration-150";

function PageLink({
  item,
  depth,
  onNavigate,
}: {
  item: PageTree.Item;
  depth: number;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const active = pathname === item.url;
  return (
    // The page's own description: what it covers, beyond its title.
    <Hint text={item.description} side="right">
      <Link
        href={item.url}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        className={cn(
          rowClass,
          active
            ? "border-primary bg-primary-soft font-medium text-primary"
            : "border-transparent text-muted-foreground hover:border-border-muted hover:text-foreground",
        )}
        style={{ paddingLeft: 12 + depth * 12 }}
      >
        {item.icon ? <span className="shrink-0 [&_svg]:size-4">{item.icon}</span> : null}
        <span className="min-w-0 truncate">{item.name}</span>
      </Link>
    </Hint>
  );
}

function FolderNode({
  folder,
  depth,
  onNavigate,
}: {
  folder: PageTree.Folder;
  depth: number;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const holdsCurrent = containsUrl(folder, pathname);
  const [open, setOpen] = React.useState(holdsCurrent || folder.defaultOpen === true);
  // Navigating into a folder from elsewhere (search, a link in the text)
  // opens it; it never closes one the reader opened. Adjusted during render
  // (react.dev "storing information from previous renders"), not in an effect.
  const [held, setHeld] = React.useState(holdsCurrent);
  if (held !== holdsCurrent) {
    setHeld(holdsCurrent);
    if (holdsCurrent) setOpen(true);
  }

  const indexActive = folder.index?.url === pathname;
  const label = (
    <>
      {folder.icon ? <span className="shrink-0 [&_svg]:size-4">{folder.icon}</span> : null}
      <span className="min-w-0 flex-1 truncate">{folder.name}</span>
    </>
  );

  return (
    <li>
      <div
        className={cn(
          "flex items-center",
          indexActive && "bg-primary-soft",
        )}
      >
        {folder.index ? (
          <Hint text={folder.index.description} side="right">
            <Link
              href={folder.index.url}
              onClick={() => {
                setOpen(true);
                onNavigate?.();
              }}
              aria-current={indexActive ? "page" : undefined}
              className={cn(
                rowClass,
                "font-medium",
                indexActive
                  ? "border-primary text-primary"
                  : "border-transparent text-foreground hover:border-border-muted",
              )}
              style={{ paddingLeft: 12 + depth * 12 }}
            >
              {label}
            </Link>
          </Hint>
        ) : (
          <Hint text={open ? "Ascundeți paginile secțiunii" : "Arătați paginile secțiunii"} side="right">
            <button
              type="button"
              onClick={() => setOpen((o) => !o)}
              className={cn(rowClass, "border-transparent font-medium text-foreground")}
              style={{ paddingLeft: 12 + depth * 12 }}
            >
              {label}
            </button>
          </Hint>
        )}
        <Hint text={open ? "Ascundeți paginile secțiunii" : "Arătați paginile secțiunii"} side="right">
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-label={open ? "Restrânge secțiunea" : "Extinde secțiunea"}
            aria-expanded={open}
            className="flex size-7 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground"
          >
            <ChevronRight
              aria-hidden
              className={cn("size-4 transition-transform duration-150", open && "rotate-90")}
            />
          </button>
        </Hint>
      </div>
      {open ? (
        <NodeList nodes={folder.children} depth={depth + 1} onNavigate={onNavigate} />
      ) : null}
    </li>
  );
}

function NodeList({
  nodes,
  depth,
  onNavigate,
}: {
  nodes: PageTree.Node[];
  depth: number;
  onNavigate?: () => void;
}) {
  return (
    <ul className="grid gap-px">
      {nodes.map((node, i) => {
        if (node.type === "separator") {
          return (
            <li
              key={node.$id ?? `sep-${i}`}
              className="px-3 pb-1 pt-4 font-mono text-[11px] uppercase tracking-[0.04em] text-faint"
            >
              {node.name}
            </li>
          );
        }
        if (node.type === "folder") {
          return (
            <FolderNode
              key={node.$id ?? `folder-${i}`}
              folder={node}
              depth={depth}
              onNavigate={onNavigate}
            />
          );
        }
        return (
          <li key={node.$id ?? node.url}>
            <PageLink item={node} depth={depth} onNavigate={onNavigate} />
          </li>
        );
      })}
    </ul>
  );
}

export function DocsTree({
  tree,
  onNavigate,
}: {
  tree: PageTree.Root;
  onNavigate?: () => void;
}) {
  return (
    <nav aria-label="Cuprinsul documentației">
      <NodeList nodes={tree.children} depth={0} onNavigate={onNavigate} />
    </nav>
  );
}
