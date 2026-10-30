import "server-only";

import { auth } from "@clerk/nextjs/server";
import { cookies } from "next/headers";

import { isDemo } from "@/lib/demo/mode";
import { DEMO_PERSONA_COOKIE, personaByKey } from "@/lib/demo/personas";

// The cabinet's titular (#171): its creator, Clerk role org:owner. In the
// demo deployment, the „owner” persona plays that part.
export async function isPracticeOwner(): Promise<boolean> {
  if (isDemo()) {
    const jar = await cookies();
    return personaByKey(jar.get(DEMO_PERSONA_COOKIE)?.value).key === "owner";
  }
  const { orgRole } = await auth();
  return orgRole === "org:owner";
}
