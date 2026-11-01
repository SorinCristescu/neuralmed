// The last in-app screen an admin was on before opening Suport (#224): it
// pre-fills the sesizare's «Ecran». Kept per tab, in sessionStorage.

export const LAST_PAGE_KEY = "nm_support_last_page";

export function readLastPage(): string {
  try {
    return window.sessionStorage.getItem(LAST_PAGE_KEY) ?? "";
  } catch {
    return "";
  }
}
