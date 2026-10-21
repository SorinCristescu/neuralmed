// The receptionist speaks to patients with the Romanian polite form
// ("dumneavoastră": doriți, puteți, vă rog), never "tu". Calls drifted into
// "vrei", "te programez", "îți trimit" mid-conversation; the prompt asks for
// the polite form and this check makes an informal reply unsendable (the
// turn is retried once on the stronger model, like a false success claim).

// Word boundaries that understand Romanian letters (JS \b is ASCII-only,
// so "îți" or "poți" would never match it).
const word = (alternatives: string) => new RegExp(`(?<!\\p{L})(?:${alternatives})(?!\\p{L})`, "u");

const INFORMAL: RegExp[] = [
  word("tu|tine"),
  word("îți|iti|ți|ti|ție|tie"),
  word("ți-am|ti-am|te-am|ți-l|ți-o"),
  word("vrei|poți|poti|dorești|doresti|ești|esti|alegi|preferi|spune-mi|zi-mi"),
  word("ai nevoie|ai mai|ai o|ai vreo"),
  word("te rog|te programez|te sun|te ajut|te aștept|te astept|te anunț|te anunt|te mut"),
  word("programarea ta|numele tău|numărul tău|numele tau|numarul tau"),
];

export function usesInformalAddress(text: string): boolean {
  const t = text.toLowerCase();
  return INFORMAL.some((re) => re.test(t));
}
