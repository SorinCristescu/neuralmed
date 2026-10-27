"use client";

import { AuthenticateWithRedirectCallback } from "@clerk/nextjs";

// OAuth return handler. Google redirects here after consent; Clerk completes
// the sign-in/sign-up (including new-user transfer) and then navigates to the
// app or back to sign-in on failure. Rendering the component IS the handler.
// Both land on /start, which sends a patient account to the portal (#85).
export default function SSOCallbackPage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center bg-background p-8">
      <p className="font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
        Se finalizează autentificarea…
      </p>
      <AuthenticateWithRedirectCallback
        signInForceRedirectUrl="/start"
        signUpForceRedirectUrl="/start"
        continueSignUpUrl="/sign-up"
      />
    </main>
  );
}
