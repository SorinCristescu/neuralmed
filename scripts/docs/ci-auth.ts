import { mkdirSync } from "node:fs";

import { chromium } from "@playwright/test";
import { clerk, clerkSetup } from "@clerk/testing/playwright";

import { APP_URL, AUTH_DIR, authFile } from "./engine";
import type { Persona } from "./shots";

// CI sign-in for docs:check (docs-drift.yml). Each persona is a demo user of
// the demo cabinet, signed in with a Clerk sign-in token minted from
// CLERK_SECRET_KEY — no password, no CAPTCHA. The session is saved where
// docs:capture/docs:check expect it. Locally, use npm run docs:login.

const EMAIL: Record<Persona, string | undefined> = {
  medic: process.env.DOCS_USER_MEDIC,
  receptie: process.env.DOCS_USER_RECEPTIE,
  admin: process.env.DOCS_USER_ADMIN,
  platforma: process.env.DOCS_USER_PLATFORMA,
};

async function main() {
  await clerkSetup();
  mkdirSync(AUTH_DIR, { recursive: true });
  const browser = await chromium.launch();
  try {
    for (const [persona, emailAddress] of Object.entries(EMAIL) as [Persona, string | undefined][]) {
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
      // Cabinet members work inside an active organization: pick the demo
      // cabinet (the demo users belong to it alone).
      if (persona !== "platforma") {
        await page.evaluate(async () => {
          type ClerkLike = {
            user?: { organizationMemberships?: { organization: { id: string } }[] };
            setActive: (p: { organization: string }) => Promise<void>;
          };
          const c = (window as unknown as { Clerk: ClerkLike }).Clerk;
          const membership = c.user?.organizationMemberships?.[0];
          if (membership) await c.setActive({ organization: membership.organization.id });
        });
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
