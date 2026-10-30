"use server";

import { accountRights, type AccountRights } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import { isPracticeOwner } from "@/lib/auth/owner";

// What „Contul meu” and Date personale offer this member (#171). The rule
// itself is accountRights in capabilities.ts.
export async function getMyAccountRights(): Promise<AccountRights> {
  const [ctx, isOwner] = await Promise.all([getPracticeContext(), isPracticeOwner()]);
  return accountRights({ isAdmin: ctx.isAdmin, isOwner });
}
