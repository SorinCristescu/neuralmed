import { BrandLock } from "@/components/brand/brand-lock";
import { recallPracticeName } from "@/features/recall/server/recall";
import { unsubscribeSecret } from "@/features/workflows/server/outreach";
import { readUnsubscribeToken } from "@/features/workflows/unsubscribe";

import { UnsubscribeButton } from "./UnsubscribeButton";

export const metadata = { title: "Dezabonare", robots: { index: false } };

// Where the unsubscribe link of a NeuralMed marketing e-mail lands
// (Automatizări, docs/plans/automatizari.md step 16). A button, not the
// visit itself, unsubscribes: mail scanners open links on their own.
export default async function UnsubscribePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const target = readUnsubscribeToken(token, unsubscribeSecret());
  // A cabinet's recall (#94) names the cabinet; the rest are NeuralMed's own lists.
  const practice = target?.list === "recall" && target.scope ? await recallPracticeName(target.scope) : null;
  const what =
    target?.list === "recall"
      ? `emailurile „E timpul pentru control” de la ${practice ?? "cabinet"}`
      : target?.list === "newsletter"
        ? "newsletterul NeuralMed"
        : "e-mailurile de prezentare NeuralMed";
  return (
    <main className="grid min-h-svh place-items-center bg-background p-6">
      <div className="grid w-full max-w-lg gap-6 border border-border-muted bg-card p-8 sm:p-10">
        <BrandLock />
        {target ? (
          <>
            <div className="grid gap-3">
              <h1 className="text-2xl font-medium text-balance">Dezabonare</h1>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Adresa <strong className="text-foreground">{target.email}</strong> nu va mai primi {what}.
              </p>
            </div>
            <UnsubscribeButton token={token} />
          </>
        ) : (
          <div className="grid gap-3">
            <h1 className="text-2xl font-medium">Linkul nu este valid</h1>
            <p className="text-sm text-muted-foreground">
              Deschideți linkul complet din e-mail sau scrieți-ne la office@neuralmed.io și vă dezabonăm noi.
            </p>
          </div>
        )}
      </div>
    </main>
  );
}
