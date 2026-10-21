// Shape of the public legal documents (/confidentialitate, /termeni, /dpa).
// Plain data, no JSX: counsel edits the text files without touching layout.

export type T = { ro: string; en: string };

export type Block =
  | { p: T }
  | { list: T[] }
  | { table: { head: T[]; rows: T[][] } }
  | { links: { href: string; label: T }[] };

export type LegalSection = { id: string; title: T; blocks: Block[] };

export type LegalDoc = {
  slug: "confidentialitate" | "termeni" | "dpa";
  chip: { ro: string; en: string };
  title: T;
  lead: T;
  sections: LegalSection[];
};
