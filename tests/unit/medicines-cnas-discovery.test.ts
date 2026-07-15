import { describe, expect, it } from "vitest";

import {
  discoverCnasLinks,
  extractDate,
} from "@/features/medicines/sync/cnas-discovery";

// CNAS link discovery (brief §4.5): extract dated ordinance links from the
// listing page; valid_from comes from the ordinance's stated date, never the
// fetch date. Zero links is a signal the caller escalates (discovery_empty).

const BASE = "https://cnas.ro/medicamente/";

describe("extractDate", () => {
  it("reads dd.mm.yyyy", () => {
    expect(extractDate("Lista valabilă de la 01.03.2026")).toBe("2026-03-01");
  });
  it("reads Romanian month names with diacritics", () => {
    expect(extractDate("valabil de la 1 martie 2026")).toBe("2026-03-01");
    expect(extractDate("Modificări C2 — 15 iulie 2026")).toBe("2026-07-15");
  });
  it("returns null when no date exists", () => {
    expect(extractDate("Lista medicamentelor compensate")).toBeNull();
  });
});

describe("discoverCnasLinks", () => {
  it("extracts spreadsheet links with dates from label or href", () => {
    const html = `
      <ul>
        <li><a href="/files/lista-01.03.2026.xlsx">Listă prețuri de referință valabilă de la 1 martie 2026</a></li>
        <li><a href="https://cnas.ro/files/c2-modificari.xls">Modificări sublista C2 — 15.07.2026</a></li>
        <li><a href="/despre-noi">Despre CNAS</a></li>
        <li><a href="/files/ordin.pdf">Ordin PDF</a></li>
      </ul>`;
    const links = discoverCnasLinks(html, BASE);
    expect(links).toEqual([
      {
        url: "https://cnas.ro/files/lista-01.03.2026.xlsx",
        label: "Listă prețuri de referință valabilă de la 1 martie 2026",
        validFrom: "2026-03-01",
      },
      {
        url: "https://cnas.ro/files/c2-modificari.xls",
        label: "Modificări sublista C2 — 15.07.2026",
        validFrom: "2026-07-15",
      },
    ]);
  });

  it("returns an empty list for a page without spreadsheet links (caller escalates)", () => {
    expect(discoverCnasLinks("<p>Pagină în construcție</p>", BASE)).toEqual([]);
  });

  it("dedupes repeated hrefs and keeps a null validFrom for undated links", () => {
    const html = `
      <a href="/f/a.xlsx">Lista nouă</a>
      <a href="/f/a.xlsx">Lista nouă (repetat)</a>`;
    const links = discoverCnasLinks(html, BASE);
    expect(links).toHaveLength(1);
    expect(links[0].validFrom).toBeNull();
  });
});
