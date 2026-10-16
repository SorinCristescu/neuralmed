"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useAuth, useSignIn } from "@clerk/nextjs";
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

type Step = "start" | "code";

export default function SignInPage() {
  const { signIn } = useSignIn();
  const router = useRouter();

  const [step, setStep] = React.useState<Step>("start");
  const [email, setEmail] = React.useState("");
  const [code, setCode] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  // Already signed in (including a pending session whose cabinet isn't
  // chosen yet): signIn.create would only fail with "already signed in", so
  // go where the session can continue.
  const { isSignedIn } = useAuth({ treatPendingAsSignedOut: false });
  React.useEffect(() => {
    if (isSignedIn) router.replace("/dashboard");
  }, [isSignedIn, router]);

  async function handleGoogle() {
    if (!signIn || pending) return;
    setPending(true);
    setError(null);
    const { error: ssoError } = await signIn.sso({
      strategy: "oauth_google",
      redirectUrl: "/dashboard",
      redirectCallbackUrl: "/sso-callback",
    });
    // On success the browser navigates to Google; we only return on failure.
    if (ssoError) {
      setError(ssoError.longMessage ?? ssoError.message);
      setPending(false);
    }
  }

  async function handleEmail(e: React.FormEvent) {
    e.preventDefault();
    if (!signIn || pending) return;
    setPending(true);
    setError(null);

    const { error: createError } = await signIn.create({ identifier: email });
    if (createError) {
      setError(createError.longMessage ?? createError.message);
      setPending(false);
      return;
    }

    const { error: sendError } = await signIn.emailCode.sendCode();
    if (sendError) {
      setError(sendError.longMessage ?? sendError.message);
    } else {
      setStep("code");
    }
    setPending(false);
  }

  const handleCode = React.useCallback(
    async (value: string) => {
      if (!signIn || pending) return;
      setPending(true);
      setError(null);

      const { error: verifyError } = await signIn.emailCode.verifyCode({
        code: value,
      });
      if (verifyError) {
        setError(verifyError.longMessage ?? verifyError.message);
        setCode("");
        setPending(false);
        return;
      }

      if (signIn.status === "complete") {
        const { error: finalizeError } = await signIn.finalize();
        if (finalizeError) {
          setError(finalizeError.longMessage ?? finalizeError.message);
          setPending(false);
          return;
        }
        router.push("/dashboard");
        return;
      }
      setError("Verificarea nu s-a putut finaliza.");
      setPending(false);
    },
    [signIn, pending, router],
  );

  async function handleResend() {
    if (!signIn || pending) return;
    setPending(true);
    setError(null);
    const { error: resendError } = await signIn.emailCode.sendCode();
    if (resendError) {
      setError(resendError.longMessage ?? resendError.message);
    }
    setPending(false);
  }

  if (step === "code") {
    return (
      <main className="flex flex-1 flex-col items-center justify-center bg-background p-8">
        <NMCard className="w-full max-w-sm">
          <NMCardHeader className="text-center gap-4">
            <BrandLock className="justify-self-center" />
            <NMCardTitle className="text-3xl">Verificați emailul</NMCardTitle>
            <NMCardDescription>
              Am trimis un cod de conectare la {email}.
            </NMCardDescription>
          </NMCardHeader>
          <NMCardContent className="justify-items-center">
            <NMOtp
              value={code}
              onChange={setCode}
              onComplete={handleCode}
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
              onClick={() => handleCode(code)}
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
          <NMCardTitle className="text-3xl">Autentificare</NMCardTitle>
          <NMCardDescription>
            Intrați în contul NeuralMed al cabinetului.
          </NMCardDescription>
        </NMCardHeader>
        <form onSubmit={handleEmail}>
          <NMCardContent>
            <NMGoogleButton
              disabled={!signIn || pending}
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
          </NMCardContent>
          <NMCardFooter>
            <NMButton type="submit" size="bar" disabled={!signIn || pending}>
              {pending ? "Se trimite codul…" : "Continuă cu email"}
            </NMButton>
            <p className="text-center font-mono text-sm text-muted-foreground">
              Nu aveți cont?{" "}
              <Link
                href="/sign-up"
                className="font-medium text-foreground underline underline-offset-4"
              >
                Creați unul
              </Link>
            </p>
          </NMCardFooter>
        </form>
      </NMCard>
    </main>
  );
}
