"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useSignUp } from "@clerk/nextjs";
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

type Step = "start" | "verify";

export default function SignUpPage() {
  const { signUp } = useSignUp();
  const router = useRouter();

  const [step, setStep] = React.useState<Step>("start");
  const [email, setEmail] = React.useState("");
  const [code, setCode] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  async function handleGoogle() {
    if (!signUp || pending) return;
    setPending(true);
    setError(null);
    const { error: ssoError } = await signUp.sso({
      strategy: "oauth_google",
      redirectUrl: "/dashboard",
      redirectCallbackUrl: "/sso-callback",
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

    const { error: createError } = await signUp.create({ emailAddress: email });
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

      const { error: verifyError } = await signUp.verifications.verifyEmailCode(
        { code: value },
      );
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
        router.push("/dashboard");
        return;
      }
      // Instance config requires only email today; if required fields are
      // ever added in Clerk, this needs a "continue" step.
      setError("Verificarea nu s-a putut finaliza.");
      setPending(false);
    },
    [signUp, pending, router],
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

  if (step === "verify") {
    return (
      <main className="flex flex-1 flex-col items-center justify-center bg-background p-8">
        <NMCard className="w-full max-w-sm">
          <NMCardHeader className="text-center gap-4">
            <BrandLock className="justify-self-center" />
            <NMCardTitle className="text-3xl">Verificați emailul</NMCardTitle>
            <NMCardDescription>
              Am trimis un cod de verificare la {email}.
            </NMCardDescription>
          </NMCardHeader>
          <NMCardContent className="justify-items-center">
            <NMOtp
              value={code}
              onChange={setCode}
              onComplete={handleVerify}
              disabled={pending}
              autoFocus
            />
            {error && (
              <p className="font-mono text-xs uppercase tracking-[0.04em] text-destructive">
                {error}
              </p>
            )}
            <NMButton
              variant="link"
              size="sm"
              disabled={pending}
              onClick={handleResend}
            >
              Retrimite codul
            </NMButton>
          </NMCardContent>
          <NMCardFooter>
            <NMButton
              size="bar"
              disabled={pending || code.length < 6}
              onClick={() => handleVerify(code)}
            >
              {/* The OTP input submits on its 6th digit, so this is usually
                  already verifying by the time it is noticed — say so. */}
              {pending ? "Se verifică…" : "Continuă"}
            </NMButton>
          </NMCardFooter>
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
          <NMCardDescription>
            Contul dumneavoastră de medic — cabinetul se creează imediat după
            autentificare.
          </NMCardDescription>
        </NMCardHeader>
        <form onSubmit={handleEmail}>
          <NMCardContent>
            <NMGoogleButton
              disabled={!signUp || pending}
              onClick={handleGoogle}
            >
              Continuă cu Google
            </NMGoogleButton>
            <NMDivider label="sau" />
            <NMField label="Email" htmlFor="email" error={error}>
              <NMInput
                id="email"
                type="email"
                autoComplete="email"
                placeholder="nume@cabinet.ro"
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
            <p className="text-center font-mono text-sm text-muted-foreground">
              Aveți deja cont?{" "}
              <Link
                href="/sign-in"
                className="font-medium text-foreground underline underline-offset-4"
              >
                Autentificați-vă
              </Link>
            </p>
          </NMCardFooter>
        </form>
      </NMCard>
    </main>
  );
}
