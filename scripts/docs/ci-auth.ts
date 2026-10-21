import { mkdirSync } from "node:fs";

import { chromium } from "@playwright/test";
import { clerk, clerkSetup } from "@clerk/testing/playwright";

import { APP_URL, AUTH_DIR, authFile, type Session } from "./engine";

// CI sign-in for docs:check (docs-drift.yml). Two sessions: "demo", a user
// with demo staff access (the engine picks the persona per shot), and
// "platforma". Signed in with a Clerk sign-in token minted from
// CLERK_SECRET_KEY: no password, no CAPTCHA. Locally, use npm run docs:auth.

const EMAIL: Record<Session, string | undefined> = {
  demo: process.env.DOCS_USER_DEMO,
  platforma: process.env.DOCS_USER_PLATFORMA,
};

async function main() {
  await clerkSetup();
  mkdirSync(AUTH_DIR, { recursive: true });
  const browser = await chromium.launch();
  try {
    for (const [persona, emailAddress] of Object.entries(EMAIL) as [Session, string | undefined][]) {
      if (!emailAddress) {
        console.log(`- ${persona}: fără utilizator demo (DOCS_USER_${persona.toUpperCase()}), sărit`);
        continue;
      }
      const context = await browser.newContext({
        extraHTTPHeaders: process.env.VERCEL_AUTOMATION_BYPASS_SECRET
          ? { "x-vercel-protection-bypass": process.env.VERCEL_AUTOMATION_BYPASS_SECRET }
          : undefined,
      });
      const page = await context.newPage();
      await page.goto(`${APP_URL}/sign-in`);
      await clerk.signIn({ page, emailAddress });
      if (persona === "demo") {
        await context.addCookies([{ name: "nm_demo_welcomed", value: "1", url: APP_URL }]);
      }
      await page.goto(`${APP_URL}${persona === "platforma" ? "/platform/today" : "/dashboard"}`);
      await page.waitForLoadState("networkidle").catch(() => {});
      await context.storageState({ path: authFile(persona) });
      await context.close();
      console.log(`✓ ${persona}`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
