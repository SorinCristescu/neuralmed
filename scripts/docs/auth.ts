import { mkdirSync } from "node:fs";

import { createClerkClient } from "@clerk/backend";
import { chromium } from "@playwright/test";
import { clerk, clerkSetup } from "@clerk/testing/playwright";

import { APP_URL, AUTH_DIR, authFile, type Session } from "./engine";

// npm run docs:auth <demo|platforma>
//
// Signs in the dedicated capture user and saves the session for
// docs:capture / docs:check (docs/plans/documentatie-capturi.md). No
// password: a Clerk sign-in token minted with CLERK_SECRET_KEY.
//
//  - demo:      the local demo app (DEMO_MODE=1). The user has demo staff
//               access, so it gets its own demo cabinet; the persona is
//               chosen per shot by the engine.
//  - platforma: the local app in platform mode, run against the demo DB with
//               this user listed in SUPERADMIN_CLERK_IDS for that process.
//
// Runs only against a Clerk development instance (pk_test): it creates a
// test user, which must never happen on a production instance.

export const DOCS_USER_EMAIL = process.env.DOCS_USER_EMAIL ?? "documentatie+clerk_test@example.com";

async function ensureDocsUser(): Promise<string> {
  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey) throw new Error("Lipsește CLERK_SECRET_KEY (.env.local).");
  const client = createClerkClient({ secretKey });
  const found = await client.users.getUserList({ emailAddress: [DOCS_USER_EMAIL] });
  const demoAccess = { kind: "staff", grantedAt: new Date().toISOString() };
  if (found.data[0]) {
    const user = found.data[0];
    const meta = (user.publicMetadata ?? {}) as Record<string, unknown>;
    if ((meta.demoAccess as { kind?: string } | undefined)?.kind !== "staff") {
      await client.users.updateUserMetadata(user.id, { publicMetadata: { ...meta, demoAccess } });
    }
    return user.id;
  }
  const user = await client.users.createUser({
    emailAddress: [DOCS_USER_EMAIL],
    firstName: "Documentație",
    lastName: "NeuralMed",
    skipPasswordRequirement: true,
    publicMetadata: { demoAccess },
  });
  console.log(`✓ Utilizator de capturi creat: ${DOCS_USER_EMAIL} (${user.id})`);
  return user.id;
}

async function main() {
  const session = process.argv[2] as Session;
  if (session !== "demo" && session !== "platforma") {
    console.error("Folosire: npm run docs:auth <demo|platforma>");
    process.exit(1);
  }
  const pk = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? "";
  if (!pk.startsWith("pk_test_")) {
    throw new Error("docs:auth rulează doar pe o instanță Clerk de dezvoltare (pk_test_…).");
  }
  const userId = await ensureDocsUser();
  console.log(`Utilizator de capturi: ${userId}`);

  await clerkSetup({ publishableKey: pk, secretKey: process.env.CLERK_SECRET_KEY });
  mkdirSync(AUTH_DIR, { recursive: true });
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`${APP_URL}/sign-in`);
    await clerk.signIn({ page, emailAddress: DOCS_USER_EMAIL });
    const landing = session === "platforma" ? "/platform/today" : "/dashboard";
    if (session === "demo") {
      await context.addCookies([{ name: "nm_demo_welcomed", value: "1", url: APP_URL }]);
    }
    // The first demo visit seeds the cabinet; give it time.
    await page.goto(`${APP_URL}${landing}`, { timeout: 120_000 });
    await page.waitForLoadState("networkidle").catch(() => {});
    const path = new URL(page.url()).pathname;
    if (!path.startsWith(landing)) {
      throw new Error(`După autentificare s-a ajuns la ${path}, nu la ${landing}.`);
    }
    await context.storageState({ path: authFile(session) });
    console.log(`✓ Sesiune salvată: .auth/docs/${session}.json`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
