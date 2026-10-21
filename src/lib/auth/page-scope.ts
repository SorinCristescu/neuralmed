import "server-only";

import { redirect } from "next/navigation";

import { canOpen, homeFor, type AppPage } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";

/**
 * Page guard: a member who may not open `page` (see canOpen) lands on their
 * home instead. The menu already hides the page; this covers typed or
 * bookmarked URLs.
 */
export async function requirePage(page: AppPage): Promise<void> {
  const ctx = await getPracticeContext();
  if (!canOpen(ctx, page)) redirect(homeFor(ctx));
}
