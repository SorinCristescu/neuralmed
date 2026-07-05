"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useSignUp } from "@clerk/nextjs";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";

type Step = "start" | "verify";

export default function SignUpPage() {
  const { signUp } = useSignUp();
  const router = useRouter();

  const [step, setStep] = React.useState<Step>("start");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [code, setCode] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  async function handleStart(e: React.FormEvent) {
    e.preventDefault();
    if (!signUp || pending) return;
    setPending(true);
    setError(null);

    const { error: createError } = await signUp.password({
      emailAddress: email,
      password,
    });

    if (createError) {
      setError(createError.longMessage ?? createError.message);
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
      // Instance config requires only email+password today; if required
      // fields are ever added in Clerk, this needs a "continue" step.
      setError("Verificarea nu s-a putut finaliza.");
      setPending(false);
    },
    [signUp, pending, router],
  );

  if (step === "verify") {
    return (
      <main className="flex flex-1 flex-col items-center justify-center p-8">
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle>Verificați emailul</CardTitle>
            <CardDescription>
              Am trimis un cod de verificare la {email}.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid justify-items-center gap-4">
            <InputOTP
              maxLength={6}
              value={code}
              onChange={setCode}
              onComplete={handleVerify}
              disabled={pending}
              autoFocus
            >
              <InputOTPGroup>
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <InputOTPSlot key={i} index={i} />
                ))}
              </InputOTPGroup>
            </InputOTP>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button
              variant="link"
              size="sm"
              disabled={pending}
              onClick={async () => {
                if (!signUp || pending) return;
                setPending(true);
                setError(null);
                const { error: resendError } =
                  await signUp.verifications.sendEmailCode();
                if (resendError) {
                  setError(resendError.longMessage ?? resendError.message);
                }
                setPending(false);
              }}
            >
              Retrimite codul
            </Button>
          </CardContent>
          <CardFooter>
            <Button
              className="w-full"
              disabled={pending || code.length < 6}
              onClick={() => handleVerify(code)}
            >
              Continuă
            </Button>
          </CardFooter>
        </Card>
      </main>
    );
  }

  return (
    <main className="flex flex-1 flex-col items-center justify-center p-8">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>Creați contul</CardTitle>
          <CardDescription>
            Contul dumneavoastră de medic — cabinetul se creează imediat după
            autentificare.
          </CardDescription>
        </CardHeader>
        <form onSubmit={handleStart}>
          <CardContent className="grid gap-4">
            <div className="grid gap-2">
              <label htmlFor="email" className="text-sm font-medium">
                Email
              </label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                placeholder="nume@cabinet.ro"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="grid gap-2">
              <label htmlFor="password" className="text-sm font-medium">
                Parolă
              </label>
              <Input
                id="password"
                type="password"
                autoComplete="new-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            {/* Clerk smart CAPTCHA mounts here during sign-up */}
            <div id="clerk-captcha" className="empty:hidden" />
            {error && <p className="text-sm text-destructive">{error}</p>}
          </CardContent>
          <CardFooter className="mt-6 grid gap-3">
            <Button type="submit" className="w-full" disabled={!signUp || pending}>
              {pending ? "Se creează…" : "Continuă"}
            </Button>
            <p className="text-center text-sm text-muted-foreground">
              Aveți deja cont?{" "}
              <Link
                href="/sign-in"
                className="font-medium text-foreground underline underline-offset-4"
              >
                Autentificați-vă
              </Link>
            </p>
          </CardFooter>
        </form>
      </Card>
    </main>
  );
}
