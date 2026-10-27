import { auth, currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { isPatientAccount, landingFor } from "@/lib/auth/account-kind";
import { getPlatformContext } from "@/lib/auth/platform-context";

// Where sign-in lands: platform staff (superAdmin or a platform_staff row) go
// straight to the platform, even with a pending session (getPlatformContext
// and the platform gates accept it); a member of a cabinet to /dashboard; a
// patient account (#85) to the portal; anyone else to /dashboard, which also
// hosts the "choose organization" step.
export async function GET() {
  const platform = await getPlatformContext();
  if (platform) redirect(landingFor({ platformStaff: true, orgId: null, patient: false }));
  const [{ orgId }, user] = await Promise.all([auth({ treatPendingAsSignedOut: false }), currentUser()]);
  redirect(landingFor({ platformStaff: false, orgId, patient: isPatientAccount(user) }));
}
