import "server-only";

import { redirect } from "next/navigation";

import { ASSISTANT_HOME, isAssistantOnly } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";

/**
 * Pages an assistant (without admin rights) does not use: Azi, Medicație,
 * Formulare, Rapoarte, Organizație. The menu hides them; this sends a typed
 * or bookmarked URL to the assistant's home instead.
 */
export async function keepAssistantInScope(): Promise<void> {
  const ctx = await getPracticeContext();
  if (isAssistantOnly(ctx)) redirect(ASSISTANT_HOME);
}
