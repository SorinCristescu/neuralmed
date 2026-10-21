import "server-only";

import { and, eq } from "drizzle-orm";
import { cookies } from "next/headers";

import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";
import { initialsAvatar } from "@/lib/demo/avatar";
import {
  DEMO_PERSONA_COOKIE,
  DEMO_PHONE_COOKIE,
  personaByKey,
  splitPersonaName,
  type DemoPersonaKey,
} from "@/lib/demo/personas";

// Who the visitor "is" inside a demo cabinet, for the screens that show the
// signed-in user and the organisation (Profil, Organizație, the sidebar user
// card, the cabinet name in the top bar). In the real app these come from
// Clerk; in the demo they come from the persona and the demo cabinet, so the
// screens look the same and never touch the visitor's real account.

export type DemoIdentity = {
  persona: {
    key: DemoPersonaKey;
    title: string | null;
    firstName: string;
    lastName: string;
    fullName: string;
    email: string;
    phone: string;
    imageUrl: string;
  };
  cabinet: { name: string; imageUrl: string; ownerClerkId: string | null };
};

export function readDemoPhones(raw: string | undefined): Partial<Record<DemoPersonaKey, string>> {
  try {
    const v = raw ? (JSON.parse(raw) as unknown) : {};
    return v && typeof v === "object" ? (v as Partial<Record<DemoPersonaKey, string>>) : {};
  } catch {
    return {};
  }
}

export async function getDemoIdentity(ctx: PracticeContext): Promise<DemoIdentity> {
  const jar = await cookies();
  const persona = personaByKey(jar.get(DEMO_PERSONA_COOKIE)?.value);
  const [[member], [practice], [owner]] = await Promise.all([
    db1.select({ displayName: members.displayName }).from(members).where(eq(members.id, ctx.memberId)),
    db1.select({ name: practices.name }).from(practices).where(eq(practices.id, ctx.practiceId)),
    db1
      .select({ clerkUserId: members.clerkUserId })
      .from(members)
      .where(and(eq(members.practiceId, ctx.practiceId), eq(members.demoPersona, "owner"))),
  ]);
  const fullName = member?.displayName ?? persona.displayName;
  const parts = splitPersonaName(fullName);
  const cabinetName = practice?.name ?? "Cabinet demo";
  return {
    persona: {
      key: persona.key,
      ...parts,
      fullName,
      email: persona.email,
      phone: readDemoPhones(jar.get(DEMO_PHONE_COOKIE)?.value)[persona.key] ?? persona.phone,
      imageUrl: initialsAvatar(fullName),
    },
    cabinet: {
      name: cabinetName,
      imageUrl: initialsAvatar(cabinetName, "#1F2937"),
      ownerClerkId: owner?.clerkUserId ?? null,
    },
  };
}
