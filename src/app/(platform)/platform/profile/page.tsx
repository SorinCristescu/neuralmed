import { PlatformProfile } from "@/components/features/platform/PlatformProfile";
import { getPlatformContext } from "@/lib/auth/platform-context";
import { PLATFORM_ROLE_LABEL } from "@/lib/auth/platform-capabilities";

export const metadata = { title: "Profil" };

// Platformă → Profil: the staff member's own account, without the cabinet
// pieces (parafă, assistant, subscription). The layout already checked staff.
export default async function PlatformProfilePage() {
  const ctx = await getPlatformContext();
  const role = ctx?.isSuperAdmin
    ? "Super-admin"
    : ctx?.platformRole
      ? PLATFORM_ROLE_LABEL[ctx.platformRole]
      : "—";
  return <PlatformProfile role={role} />;
}
