import Link from "next/link";
import { eq } from "drizzle-orm";

import { isPhysician } from "@/lib/auth/capabilities";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { members } from "@/lib/db/tier1/schema";

// Shown on every page to a physician whose parafă is empty: since 0083 a
// document can't be issued without it, and a doctor should learn that from a
// calm banner, not from a refusal with a patient waiting.
//
// Server component inside the practice-keyed column (layout.tsx), so it is
// re-evaluated per cabinet; ParafaSection calls router.refresh() after a save
// so it disappears at once.

export async function ParafaMissingBanner({ ctx }: { ctx: PracticeContext }) {
  if (!isPhysician(ctx)) return null;
  const [me] = await db1
    .select({ parafa: members.parafa })
    .from(members)
    .where(eq(members.id, ctx.memberId))
    .limit(1);
  if (!me || (me.parafa ?? "").trim() !== "") return null;

  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-warning bg-warning-soft px-4 py-2 text-sm sm:px-6"
    >
      <span className="min-w-0 flex-1">
        Completați codul de parafă: fără el nu puteți emite scrisori, adeverințe, formulare sau
        trimiteri.
      </span>
      <Link
        href="/profile#parafa"
        className="font-mono text-xs font-medium uppercase tracking-[0.04em] underline underline-offset-4"
      >
        Completează parafa
      </Link>
    </div>
  );
}
