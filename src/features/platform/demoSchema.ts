import { isRomanianPhone } from "@/lib/phone";
// Shared demo-request validation primitives — imported by BOTH the public
// client form (UX validation) and the server action (trust boundary). Keeping
// them here means the RO-phone rule and the city list cannot drift between
// "what the browser checks" and "what the server accepts". Pure module: no
// react, no server-only, safe on either side.

// București first (the default), then the 41 județ capitals, alphabetical.
export const CITIES = [
  "București",
  "Alba Iulia",
  "Alexandria",
  "Arad",
  "Bacău",
  "Baia Mare",
  "Bistrița",
  "Botoșani",
  "Brașov",
  "Brăila",
  "Buftea",
  "Buzău",
  "Călărași",
  "Cluj-Napoca",
  "Constanța",
  "Craiova",
  "Deva",
  "Drobeta-Turnu Severin",
  "Focșani",
  "Galați",
  "Giurgiu",
  "Iași",
  "Miercurea Ciuc",
  "Oradea",
  "Piatra Neamț",
  "Pitești",
  "Ploiești",
  "Reșița",
  "Râmnicu Vâlcea",
  "Satu Mare",
  "Sfântu Gheorghe",
  "Sibiu",
  "Slatina",
  "Slobozia",
  "Suceava",
  "Târgoviște",
  "Târgu Jiu",
  "Târgu Mureș",
  "Timișoara",
  "Tulcea",
  "Vaslui",
  "Zalău",
] as const;

export type City = (typeof CITIES)[number];

// Reduce any RO phone input to its 10 local digits (07…/02…/03…), tolerating
// +40 / 0040 prefixes and a dropped leading zero.
export function roDigits(input: string): string {
  let d = (input ?? "").replace(/\D/g, "");
  if (d.startsWith("0040")) d = d.slice(4);
  else if (d.startsWith("40") && d.length >= 11) d = d.slice(2);
  if (d.length === 9 && /^[237]/.test(d)) d = "0" + d;
  return d.slice(0, 10);
}

// Valid RO mobile (07) or landline (02/03), in any spelling. The one phone
// normalizer decides (lib/phone); roDigits above only shapes what is shown.
export function isValidRoPhone(input: string): boolean {
  return isRomanianPhone(input);
}

// Progressive mask: "0722 123 456" (groups of 4-3-3).
export function formatRoPhone(input: string): string {
  const d = roDigits(input);
  return [d.slice(0, 4), d.slice(4, 7), d.slice(7, 10)].filter(Boolean).join(" ");
}

// Preferred demo days: 1 to MAX_DEMO_DATES weekdays, from today on.
export const MAX_DEMO_DATES = 5;

/**
 * Server-side check of the picked days (yyyy-mm-dd): real dates, weekdays,
 * not before `today` (yyyy-mm-dd, Bucharest), no duplicates. The calendar
 * enforces the same rules in the browser.
 */
export function validDemoDates(isoDates: string[], today: string): boolean {
  if (isoDates.length < 1 || isoDates.length > MAX_DEMO_DATES) return false;
  if (new Set(isoDates).size !== isoDates.length) return false;
  return isoDates.every((iso) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
    const [y, m, d] = iso.split("-").map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return false;
    const day = date.getUTCDay();
    return day !== 0 && day !== 6 && iso >= today;
  });
}

/** Today in Bucharest, as yyyy-mm-dd. */
export function todayBucharest(now = new Date()): string {
  return now.toLocaleDateString("sv-SE", { timeZone: "Europe/Bucharest" });
}

// Picked ISO days (yyyy-mm-dd) as the human string staff read — sorted,
// RO-formatted, comma-joined.
export function formatDatesRo(isoDates: string[]): string {
  return [...isoDates]
    .sort()
    .map((iso) => {
      const [y, m, d] = iso.split("-").map(Number);
      return new Date(y, m - 1, d).toLocaleDateString("ro-RO", {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
    })
    .join(", ");
}

// What the prospect asks for. Everyone gets the demo-cabinet access link;
// `online` adds a call with the team, `onsite` a visit to the practice.
export const DEMO_TYPES = ["link", "online", "onsite"] as const;
export type DemoType = (typeof DEMO_TYPES)[number];

// Preferred hours for an online demo, the same for every picked day.
export const DEMO_SLOTS = ["09-12", "12-15", "15-18"] as const;
export type DemoSlot = (typeof DEMO_SLOTS)[number];
export const SLOT_LABEL: Record<DemoSlot, string> = {
  "09-12": "09:00–12:00",
  "12-15": "12:00–15:00",
  "15-18": "15:00–18:00",
};

// On-site demos run only in București for now.
export function onsiteAvailable(city: string): boolean {
  return city === "București";
}

export type DemoChoice = {
  demoType: DemoType;
  city: string;
  address: string;
  /** yyyy-mm-dd */
  preferredDates: string[];
  preferredSlots: string[];
};

export type DemoChoiceIssue = {
  field: "demoType" | "address" | "preferredDates" | "preferredSlots";
  message: string;
};

/**
 * Every field the chosen demo type still needs, with the message to show
 * under it; empty when the choice is complete. `today` is yyyy-mm-dd.
 */
export function demoChoiceIssues(c: DemoChoice, today: string): DemoChoiceIssue[] {
  if (c.demoType === "link") return [];
  if (c.demoType === "onsite" && !onsiteAvailable(c.city)) {
    return [{ field: "demoType", message: "Demonstrația la cabinet este disponibilă deocamdată doar în București." }];
  }
  const issues: DemoChoiceIssue[] = [];
  if (c.demoType === "onsite" && c.address.trim().length < 3) {
    issues.push({ field: "address", message: "Introduceți adresa cabinetului." });
  }
  if (!validDemoDates(c.preferredDates, today)) {
    issues.push({
      field: "preferredDates",
      message: `Alegeți între 1 și ${MAX_DEMO_DATES} zile lucrătoare, de azi înainte.`,
    });
  }
  if (c.demoType === "online") {
    const known = c.preferredSlots.every((s) => (DEMO_SLOTS as readonly string[]).includes(s));
    if (c.preferredSlots.length === 0 || !known || new Set(c.preferredSlots).size !== c.preferredSlots.length) {
      issues.push({ field: "preferredSlots", message: "Alegeți cel puțin un interval orar." });
    }
  }
  return issues;
}

/** The first of demoChoiceIssues, or null — what the server reports. */
export function demoChoiceIssue(c: DemoChoice, today: string): DemoChoiceIssue | null {
  return demoChoiceIssues(c, today)[0] ?? null;
}

// How staff read a request (Baze de date → Cereri demo, Campanii): the type,
// and what the prospect is due to receive.
export const DEMO_TYPE_LABEL: Record<DemoType, string> = {
  link: "Doar link",
  online: "Online",
  onsite: "La cabinet",
};
export const DEMO_TYPE_GETS: Record<DemoType, string> = {
  link: "Link cabinet demo",
  online: "Link cabinet demo + link call",
  onsite: "Link cabinet demo + vizită la cabinet",
};

export function formatSlots(slots: string[]): string {
  return slots.map((s) => SLOT_LABEL[s as DemoSlot] ?? s).join(", ");
}

export type DemoSignals = { repeated: boolean; possibleDuplicate: boolean };

/**
 * Per request id: `repeated` when the same email sent more than one request,
 * `possibleDuplicate` when a different email shares the phone or the
 * practice name (docs/plans/acces-demo-prospecti.md, rules 5 and 6).
 */
export function demoRequestSignals(
  rows: { id: string; email: string; phone: string | null; practiceName: string }[],
): Map<string, DemoSignals> {
  const byEmail = new Map<string, number>();
  const emailsBy = new Map<string, Set<string>>();
  const keysOf = (r: (typeof rows)[number]) => {
    const keys = [`n:${r.practiceName.trim().toLowerCase()}`];
    const phone = r.phone ? roDigits(r.phone) : "";
    if (phone) keys.push(`p:${phone}`);
    return keys;
  };
  for (const r of rows) {
    const email = r.email.trim().toLowerCase();
    byEmail.set(email, (byEmail.get(email) ?? 0) + 1);
    for (const k of keysOf(r)) emailsBy.set(k, (emailsBy.get(k) ?? new Set()).add(email));
  }
  return new Map(
    rows.map((r) => [
      r.id,
      {
        repeated: (byEmail.get(r.email.trim().toLowerCase()) ?? 0) > 1,
        possibleDuplicate: keysOf(r).some((k) => (emailsBy.get(k)?.size ?? 0) > 1),
      },
    ]),
  );
}
