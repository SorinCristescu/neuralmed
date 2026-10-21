import { redirect } from "next/navigation";

import { getPlatformContext } from "@/lib/auth/platform-context";

// Where sign-in lands: platform staff (superAdmin or a platform_staff row) go
// straight to the platform, even with a pending session (getPlatformContext
// and the platform gates accept it); everyone else goes to /dashboard, which
// also hosts the "choose organization" step.
export async function GET() {
  const ctx = await getPlatformContext();
  redirect(ctx ? "/platform/today" : "/dashboard");
}
