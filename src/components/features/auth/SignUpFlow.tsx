"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useSignIn, useSignUp } from "@clerk/nextjs";
import Link from "next/link";

import { BrandLock } from "@/components/brand/brand-lock";
import { NMButton } from "@/components/nm/button";
import {
  NMCard,
  NMCardContent,
  NMCardDescription,
  NMCardFooter,
  NMCardHeader,
  NMCardTitle,
} from "@/components/nm/card";
import { NMDivider, NMGoogleButton } from "@/components/nm/google-button";
import { NMField, NMInput } from "@/components/nm/input";
import { NMOtp } from "@/components/nm/otp";
import { HOME_OF, type AccountKind, type SignUpStart } from "@/features/auth/sign-up-start";
import { PATIENT_USER_TYPE } from "@/lib/auth/account-kind";

// Sign-up (ticket #85). First «Sunt pacient» / «Sunt cabinet sau medic»;
// then an email code (or Google), no password. A patient account is marked
// `userType: "patient"` and lands in the portal; a cabinet account lands on
// /dashboard, which creates the cabinet. An invitation into a cabinet
// (`__clerk_ticket`) asks nothing: it signs the person up, or in when they
// already have an account, and opens the cabinet.

type Step = "choose" | "email" | "verify" | "ticket";

const COPY: Record<AccountKind, { description: string; placeholder: string }> = {
  patient: {
    description: "Contul dumneavoastră de pacient: programările, fișa și rețetele, ale dumneavoastră și ale familiei.",
    placeholder: "nume@exemplu.ro",
  },
  cabinet: {
    description: "Contul dumneavoastră de medic — cabinetul se creează imediat după autentificare.",
    placeholder: "nume@cabinet.ro",
  },
};

const CHOICES: { kind: AccountKind; title: string; text: string }[] = [
  { kind: "patient", title: "Sunt pacient", text: "Văd programările, fișa și rețetele mele și ale familiei." },
  { kind: "cabinet", title: "Sunt cabinet sau medic", text: "Creez cabinetul sau intru în echipa unui cabinet." },
];

const extras = (kind: AccountKind) => (kind === "patient" ? { unsafeMetadata: { ...PATIENT_USER_TYPE } } : {});

export function SignUpFlow({ start }: { start: SignUpStart }) {
  const { signUp } = useSignUp();
  const { signIn } = useSignIn();
  const router = useRouter();

  const [step, setStep] = React.useState<Step>(start.step);
  const [kind, setKind] = React.useState<AccountKind>(start.step === "email" ? start.kind : "cabinet");
  const [email, setEmail] = React.useState("");
  const [code, setCode] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  // An invitation: sign up with the ticket, or sign in when the invited
  // email already has an account. Runs once.
  const ticketStarted = React.useRef(false);
  React.useEffect(() => {
    if (start.step !== "ticket" || !signUp || !signIn || ticketStarted.current) return;
    ticketStarted.current = true;
    void (async () => {
      const { error: upError } = await signUp.ticket({ ticket: start.ticket });
      if (!upError && signUp.status === "complete") {
        const { error: finalizeError } = await signUp.finalize();
        if (!finalizeError) return router.replace("/dashboard");
      }
      const { error: inError } = await signIn.ticket({ ticket: start.ticket });
      if (!inError && signIn.status === "complete") {
        const { error: finalizeError } = await signIn.finalize();
        if (!finalizeError) return router.replace("/dashboard");
      }
      setError("Invitația a expirat sau a fost folosită. Cereți cabinetului o invitație nouă.");
    })();
  }, [start, signUp, signIn, router]);

  async function handleGoogle() {
    if (!signUp || pending) return;
    setPending(true);
    setError(null);
    const { error: ssoError } = await signUp.sso({
      strategy: "oauth_google",
      redirectUrl: "/start",
      redirectCallbackUrl: "/sso-callback",
      ...extras(kind),
    });
    if (ssoError) {
      setError(ssoError.longMessage ?? ssoError.message);
      setPending(false);
    }
  }

  async function handleEmail(e: React.FormEvent) {
    e.preventDefault();
    if (!signUp || pending) return;
    setPending(true);
    setError(null);

    const { error: createError } = await signUp.create({ emailAddress: email, ...extras(kind) });
    if (createError) {
      setError(createError.longMessage ?? createError.message);
      setPending(false);
      return;
    }

    const { error: sendError } = await signUp.verifications.sendEmailCode();
    if (sendError) {
      setError(sendError.longMessage ?? sendError.message);
    } else {
      setStep("verify");
    }
    setPending(false);
  }

  const handleVerify = React.useCallback(
    async (value: string) => {
      if (!signUp || pending) return;
      setPending(true);
      setError(null);

      const { error: verifyError } = await signUp.verifications.verifyEmailCode({ code: value });
      if (verifyError) {
        setError(verifyError.longMessage ?? verifyError.message);
        setCode("");
        setPending(false);
        return;
      }

      if (signUp.status === "complete") {
        const { error: finalizeError } = await signUp.finalize();
        if (finalizeError) {
          setError(finalizeError.longMessage ?? finalizeError.message);
          setPending(false);
          return;
        }
        router.push(HOME_OF[kind]);
        return;
      }
      // Instance config requires only email today; if required fields are
      // ever added in Clerk, this needs a "continue" step.
      setError("Verificarea nu s-a putut finaliza.");
      setPending(false);
    },
    [signUp, pending, router, kind],
  );

  async function handleResend() {
    if (!signUp || pending) return;
    setPending(true);
    setError(null);
    const { error: resendError } = await signUp.verifications.sendEmailCode();
    if (resendError) {
      setError(resendError.longMessage ?? resendError.message);
    }
    setPending(false);
  }

  if (step === "ticket") {
    return (
      <main className="flex flex-1 flex-col items-center justify-center bg-background p-8">
        <NMCard className="w-full max-w-sm">
          <NMCardHeader className="text-center gap-4">
            <BrandLock className="justify-self-center" />
            <NMCardTitle className="text-3xl">Invitație în cabinet</NMCardTitle>
            <NMCardDescription>{error ?? "Vă deschidem cabinetul…"}</NMCardDescription>
          </NMCardHeader>
          {error && (
            <NMCardFooter>
              <p className="text-center font-mono text-sm text-muted-foreground">
                <Link href="/sign-in" className="font-medium text-foreground underline underline-offset-4">
                  Autentificați-vă
                </Link>
              </p>
            </NMCardFooter>
          )}
        </NMCard>
      </main>
    );
  }

  if (step === "verify") {
    return (
      <main className="flex flex-1 flex-col items-center justify-center bg-background p-8">
        <NMCard className="w-full max-w-sm">
          <NMCardHeader className="text-center gap-4">
            <BrandLock className="justify-self-center" />
            <NMCardTitle className="text-3xl">Verificați emailul</NMCardTitle>
            <NMCardDescription>Am trimis un cod de verificare la {email}.</NMCardDescription>
          </NMCardHeader>
          <NMCardContent className="justify-items-center">
            <NMOtp value={code} onChange={setCode} onComplete={handleVerify} disabled={pending} autoFocus />
            {error && <p className="font-mono text-xs uppercase tracking-[0.04em] text-destructive">{error}</p>}
            <NMButton variant="link" size="sm" disabled={pending} onClick={handleResend}>
              Retrimite codul
            </NMButton>
          </NMCardContent>
          <NMCardFooter>
            <NMButton size="bar" disabled={pending || code.length < 6} onClick={() => handleVerify(code)}>
              {/* The OTP input submits on its 6th digit, so this is usually
                  already verifying by the time it is noticed — say so. */}
              {pending ? "Se verifică…" : "Continuă"}
            </NMButton>
          </NMCardFooter>
        </NMCard>
      </main>
    );
  }

  const signInLink = (
    <p className="text-center font-mono text-sm text-muted-foreground">
      Aveți deja cont?{" "}
      <Link href="/sign-in" className="font-medium text-foreground underline underline-offset-4">
        Autentificați-vă
      </Link>
    </p>
  );

  if (step === "choose") {
    return (
      <main className="flex flex-1 flex-col items-center justify-center bg-background p-8">
        <NMCard className="w-full max-w-sm">
          <NMCardHeader className="text-center gap-4">
            <BrandLock className="justify-self-center" />
            <NMCardTitle className="text-3xl">Creați contul</NMCardTitle>
            <NMCardDescription>Pentru cine este contul?</NMCardDescription>
          </NMCardHeader>
          <NMCardContent>
            <div className="grid gap-3" data-doc="alegere-cont">
              {CHOICES.map((c) => (
                <button
                  key={c.kind}
                  type="button"
                  onClick={() => {
                    setKind(c.kind);
                    setStep("email");
                  }}
                  className="grid gap-1 border border-border p-4 text-left transition-colors duration-150 ease-out hover:border-ink hover:bg-surface-card focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring"
                >
                  <span className="font-sans text-base font-semibold">{c.title}</span>
                  <span className="text-sm text-muted-foreground">{c.text}</span>
                </button>
              ))}
            </div>
          </NMCardContent>
          <NMCardFooter>{signInLink}</NMCardFooter>
        </NMCard>
      </main>
    );
  }

  return (
    <main className="flex flex-1 flex-col items-center justify-center bg-background p-8">
      <NMCard className="w-full max-w-sm">
        <NMCardHeader className="text-center gap-4">
          <BrandLock className="justify-self-center" />
          <NMCardTitle className="text-3xl">Creați contul</NMCardTitle>
          <NMCardDescription>{COPY[kind].description}</NMCardDescription>
        </NMCardHeader>
        <form onSubmit={handleEmail}>
          <NMCardContent>
            <NMGoogleButton disabled={!signUp || pending} onClick={handleGoogle}>
              Continuă cu Google
            </NMGoogleButton>
            <NMDivider label="sau" />
            <NMField label="Email" htmlFor="email" error={error}>
              <NMInput
                id="email"
                type="email"
                autoComplete="email"
                placeholder={COPY[kind].placeholder}
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </NMField>
            {/* Clerk smart CAPTCHA mounts here during sign-up */}
            <div id="clerk-captcha" className="empty:hidden" />
          </NMCardContent>
          <NMCardFooter>
            <NMButton type="submit" size="bar" disabled={!signUp || pending}>
              {pending ? "Se trimite codul…" : "Continuă cu email"}
            </NMButton>
            <NMButton type="button" variant="link" size="sm" onClick={() => setStep("choose")}>
              ← Înapoi la alegere
            </NMButton>
            {signInLink}
          </NMCardFooter>
        </form>
      </NMCard>
    </main>
  );
}
