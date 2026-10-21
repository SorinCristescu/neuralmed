import { mkdirSync } from "node:fs";

import { chromium } from "@playwright/test";

import { APP_URL, AUTH_DIR, authFile, type Session } from "./engine";

// npm run docs:login <demo|platforma>
//
// Manual fallback for docs:auth: opens a browser on the app's sign-in page.
// Sign in YOURSELF with an account that has demo staff access (demo) or
// platform access (platforma); the session is saved to
// .auth/docs/<session>.json (gitignored) for docs:capture and docs:check.
// Nobody else ever types or stores the password.

const SESSIONS: Session[] = ["demo", "platforma"];

async function main() {
  const persona = process.argv[2] as Session;
  if (!SESSIONS.includes(persona)) {
    console.error(`Folosire: npm run docs:login <${SESSIONS.join("|")}>`);
    process.exit(1);
  }
  mkdirSync(AUTH_DIR, { recursive: true });
  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await context.newPage();
  await page.goto(`${APP_URL}/sign-in`);
  console.log(`Autentificați-vă în fereastra deschisă (sesiunea „${persona}”).`);
  console.log("Sesiunea se salvează automat după ce ajungeți în aplicație.");

  const landing = persona === "platforma" ? /\/platform\// : /\/(dashboard|appointments)/;
  await page.waitForURL(landing, { timeout: 10 * 60_000 });
  await page.waitForLoadState("networkidle").catch(() => {});
  await context.storageState({ path: authFile(persona) });
  console.log(`✓ Sesiune salvată: .auth/docs/${persona}.json`);
  await browser.close();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
