// DCI grouping for the medicines autocomplete (brief §7.2). Raw results are
// noisy — the same substance repeats across packages — so we group at DISPLAY
// time on dci + concentration + pharm_form. The exact cim_code is resolved at
// SELECTION and is NEVER lost: billing and versioning depend on it (§7.2).
// Pure, so it's unit-testable and carries no DB or React coupling.

export type MedicineHit = {
  cimCode: string;
  commercialName: string;
  dci: string | null;
  concentration: string | null;
  pharmForm: string | null;
};

export type MedicineGroup = {
  key: string;
  dci: string | null;
  concentration: string | null;
  pharmForm: string | null;
  label: string; // "Ramipril 5 mg comprimate"
  items: MedicineHit[]; // each leaf keeps its cim_code
};

function groupKey(h: MedicineHit): string {
  // Fall back to the CIM code when a substance/form is missing, so unrelated
  // rows never collapse into one group.
  const dci = (h.dci ?? "").trim().toLowerCase();
  const conc = (h.concentration ?? "").trim().toLowerCase();
  const form = (h.pharmForm ?? "").trim().toLowerCase();
  if (!dci) return `cim:${h.cimCode}`;
  return `${dci}|${conc}|${form}`;
}

function groupLabel(h: MedicineHit): string {
  if (!h.dci || h.dci.trim() === "") return h.commercialName;
  return [h.dci, h.concentration, h.pharmForm]
    .filter((s) => s && s.trim() !== "")
    .join(" ");
}

export function groupByDci(hits: MedicineHit[]): MedicineGroup[] {
  const groups = new Map<string, MedicineGroup>();
  for (const h of hits) {
    const key = groupKey(h);
    let g = groups.get(key);
    if (!g) {
      g = {
        key,
        dci: h.dci,
        concentration: h.concentration,
        pharmForm: h.pharmForm,
        label: groupLabel(h),
        items: [],
      };
      groups.set(key, g);
    }
    g.items.push(h);
  }
  // Preserve input (rank) order: a group's rank is its best (first) hit.
  return [...groups.values()];
}
