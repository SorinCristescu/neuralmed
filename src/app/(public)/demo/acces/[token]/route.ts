import { notFound, redirect } from "next/navigation";

import { openDemoAccess } from "@/features/demo/server/access";
import { demoAppUrl } from "@/lib/demo/access";
import { isDemo } from "@/lib/demo/mode";

// The link in the prospect's e-mail (docs/plans/demo-lansare-si-linkuri.md).
// Real app only: it checks the access in the production DB, signs the
// prospect's Clerk user in with a short ticket and sends them to the demo
// deployment. A link that no longer works lands on /demo/oprit, on the demo
// deployment when it is configured (the page that says so and how to ask
// for a new link).
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  if (isDemo()) notFound();
  const { token } = await params;
  let result: Awaited<ReturnType<typeof openDemoAccess>>;
  try {
    result = await openDemoAccess(token);
  } catch (err) {
    console.error("[demo-access] open failed:", err instanceof Error ? err.message : err);
    result = { ok: false, reason: "unavailable" };
  }
  if (result.ok) redirect(result.redirectTo);
  redirect(`${demoAppUrl() ?? ""}/demo/oprit?motiv=${result.reason}`);
}
