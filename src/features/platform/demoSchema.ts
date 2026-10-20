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

// Valid RO mobile (07) or landline (02/03), 10 digits.
export function isValidRoPhone(input: string): boolean {
  return /^0[237]\d{8}$/.test(roDigits(input));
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
