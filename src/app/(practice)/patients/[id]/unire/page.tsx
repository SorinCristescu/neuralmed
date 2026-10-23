import { notFound } from "next/navigation";

import { MergeForm } from "@/components/features/patients/MergeForm";
import { loadMergePair } from "@/features/patients/server/merge";
import { canClinical } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";

export const metadata = { title: "Unirea fișelor" };

// Unirea fișelor (spec #1, D16): /patients/<Fișa principală>/unire?cu=<the
// other record>. Personalul clinic only; the server checks again on submit.
export default async function MergePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ cu?: string }>;
}) {
  const [{ id }, { cu }, ctx] = await Promise.all([params, searchParams, getPracticeContext()]);
  if (!canClinical(ctx)) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center p-8">
        <p className="font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
          Doar Personalul clinic unește fișe.
        </p>
      </main>
    );
  }
  const pair = cu ? await loadMergePair(ctx, id, cu).catch(() => null) : null;
  if (!pair) notFound();

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid gap-6 p-8">
        <header className="grid gap-1">
          <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">Posibil duplicat</p>
          <h1 className="font-sans text-2xl font-bold tracking-tight">Unirea fișelor</h1>
        </header>
        <MergeForm keep={pair.keep} absorb={pair.absorb} />
      </div>
    </main>
  );
}
