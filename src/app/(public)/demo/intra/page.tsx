"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useAuth, useClerk, useSignIn } from "@clerk/nextjs";
import { LoaderCircle } from "lucide-react";

import { BrandLock } from "@/components/brand/brand-lock";
import { nmButtonVariants } from "@/components/nm/button";
import { demoLandingPath, demoNextPath } from "@/lib/demo/entry";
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
const SLOW_AFTER_MS = 10_000;

export default function DemoSignIn() {
  const { signIn } = useSignIn();
  const { isLoaded, isSignedIn } = useAuth({ treatPendingAsSignedOut: false });
  const { signOut, setActive } = useClerk();
  const router = useRouter();
  const [error, setError] = React.useState<string | null>(null);
  // Safety net: if the automatic entry has not left this page after a few
  // seconds, the loader turns into a button that opens the cabinet.
  const [slow, setSlow] = React.useState(false);
  const started = React.useRef(false);

  React.useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, []);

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
    // «Deschide pe telefon» (#294) goes straight to the Teleconsultație: no
    // first-visit welcome on the way (src/proxy.ts).
    if (demoNextPath(hash)) document.cookie = "nm_demo_welcomed=1; Max-Age=31536000; Path=/; SameSite=Lax";
    // Staff and cabinet members entering here are not prospects (any more).
    document.cookie =
      hash.get("p") === "1"
        ? `${DEMO_PROSPECT_COOKIE}=1; Max-Age=${60 * 60 * 24 * 120}; Path=/; SameSite=Lax; Secure`
        : `${DEMO_PROSPECT_COOKIE}=; Max-Age=0; Path=/`;
    if (isSignedIn) {
      // Then load this page again, fragment included, signed out. Clerk's own
      // redirect to the same URL is a client-side navigation that changes
      // only the fragment, so nothing re-runs: reload explicitly.
      void signOut({ redirectUrl: window.location.href }).then(() => window.location.reload());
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
      // the ticket from the history. The first open of a prospect's link
      // starts on Documentație (src/lib/demo/entry.ts).
      window.location.replace(demoLandingPath(hash));
    })();
  }, [isLoaded, isSignedIn, signIn, signOut, setActive, router]);

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-xl flex-col justify-center gap-6 p-6">
      <BrandLock />
      <div className="grid gap-2" aria-live="polite">
        <h1 className="flex items-center gap-2 font-mono text-sm font-medium uppercase tracking-[0.04em]">
          {!error && !slow && <LoaderCircle aria-hidden className="size-4 animate-spin text-primary" />}
          {error ? "Nu am putut deschide cabinetul demo" : slow ? "Cabinetul demo este gata" : "Deschidem cabinetul demo…"}
        </h1>
        <p className="text-sm text-muted-foreground">
          {error ??
            (slow
              ? "Apăsați butonul de mai jos pentru a intra."
              : "Câteva secunde: pregătim pacienții și programările de azi.")}
        </p>
      </div>
      {!error && slow && (
        <a href="/dashboard" className={nmButtonVariants({ variant: "primary", size: "md" })}>
          Intră în cabinetul demo
        </a>
      )}
    </main>
  );
}
