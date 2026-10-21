"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useAuth, useClerk, useSignIn } from "@clerk/nextjs";

import { BrandLock } from "@/components/brand/brand-lock";
import { DEMO_PROSPECT_COOKIE } from "@/lib/demo/prospect-cookie";

// Demo deployment: the way in from the real app. On *.vercel.app the two
// deployments share no Clerk session, so the real app mints a 10-minute
// sign-in ticket and sends it here in the URL fragment (never to a server):
// /demo/acces/<token> for a prospect, /api/platform/open-demo for the
// superAdmin (Demo in the workspace switcher). `o`, when present, is the
// cabinet to open.
// Someone already signed in here is signed out first. A prospect's browser
// (p=1) keeps a cookie, so once their access ends and Clerk signs them out,
// the demo shows "access ended" instead of a sign-in form (src/proxy.ts).
export default function DemoSignIn() {
  const { signIn } = useSignIn();
  const { isLoaded, isSignedIn } = useAuth({ treatPendingAsSignedOut: false });
  const { signOut, setActive } = useClerk();
  const router = useRouter();
  const [error, setError] = React.useState<string | null>(null);
  const started = React.useRef(false);

  React.useEffect(() => {
    if (!isLoaded || !signIn || started.current) return;
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const ticket = hash.get("t");
    const organization = hash.get("o");
    if (!ticket) {
      if (isSignedIn) router.replace("/dashboard");
      // Inside a callback, not synchronously in the effect (lint: cascading renders).
      else void Promise.resolve().then(() => setError("Linkul nu este complet. Deschideți din nou linkul din e-mail."));
      return;
    }
    started.current = true;
    // Staff and cabinet members entering here are not prospects (any more).
    document.cookie =
      hash.get("p") === "1"
        ? `${DEMO_PROSPECT_COOKIE}=1; Max-Age=${60 * 60 * 24 * 120}; Path=/; SameSite=Lax; Secure`
        : `${DEMO_PROSPECT_COOKIE}=; Max-Age=0; Path=/`;
    if (isSignedIn) {
      // Reloads this page, fragment included, signed out.
      void signOut({ redirectUrl: window.location.href });
      return;
    }
    void (async () => {
      const { error: ticketError } = await signIn.ticket({ ticket });
      if (ticketError || signIn.status !== "complete") {
        setError("Linkul de intrare a expirat. Deschideți din nou linkul din e-mail.");
        return;
      }
      const { error: finalizeError } = await signIn.finalize();
      if (finalizeError) {
        setError(finalizeError.longMessage ?? finalizeError.message);
        return;
      }
      // A cabinet member opens that cabinet's demo (src/lib/demo/cabinet.ts).
      if (organization) await setActive({ organization }).catch(() => undefined);
      // A full load, so the demo's first-visit welcome runs; replace() drops
      // the ticket from the history.
      window.location.replace("/dashboard");
    })();
  }, [isLoaded, isSignedIn, signIn, signOut, setActive, router]);

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-xl flex-col justify-center gap-6 p-6">
      <BrandLock />
      <div className="grid gap-2" aria-live="polite">
        <h1 className="font-mono text-sm font-medium uppercase tracking-[0.04em]">
          {error ? "Nu am putut deschide cabinetul demo" : "Deschidem cabinetul demo…"}
        </h1>
        <p className="text-sm text-muted-foreground">
          {error ?? "Câteva secunde: pregătim pacienții și programările de azi."}
        </p>
      </div>
    </main>
  );
}
