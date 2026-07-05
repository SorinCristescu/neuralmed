"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useSignIn } from "@clerk/nextjs";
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

type Step = "start" | "code";

export default function SignInPage() {
  const { signIn } = useSignIn();
  const router = useRouter();

  const [step, setStep] = React.useState<Step>("start");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [code, setCode] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  async function handleStart(e: React.FormEvent) {
    e.preventDefault();
    if (!signIn || pending) return;
    setPending(true);
    setError(null);

    const { error: pwError } = await signIn.password({
      identifier: email,
      password,
    });

    if (pwError) {
      setError(pwError.longMessage ?? pwError.message);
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

    // Password alone wasn't enough (e.g. email-code verification required):
    // fall back to an emailed one-time code when the instance supports it.
    // needs_second_factor lands in the else branch — MFA is intentionally
    // disabled instance-wide until a TOTP step exists here.
    const emailCodeSupported = signIn.supportedFirstFactors.some(
      (f) => f.strategy === "email_code",
    );
    if (signIn.status === "needs_first_factor" && emailCodeSupported) {
      const { error: sendError } = await signIn.emailCode.sendCode();
      if (sendError) {
        setError(sendError.longMessage ?? sendError.message);
      } else {
        setStep("code");
      }
    } else {
      setError("Metoda de autentificare nu este suportată încă.");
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

  if (step === "code") {
    return (
      <main className="flex flex-1 flex-col items-center justify-center p-8">
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle>Verificați emailul</CardTitle>
            <CardDescription>
              Am trimis un cod de conectare la {email}.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid justify-items-center gap-4">
            <InputOTP
              maxLength={6}
              value={code}
              onChange={setCode}
              onComplete={handleCode}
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
          </CardContent>
          <CardFooter>
            <Button
              className="w-full"
              disabled={pending || code.length < 6}
              onClick={() => handleCode(code)}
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
          <CardTitle>Autentificare</CardTitle>
          <CardDescription>
            Intrați în contul NeuralMed al cabinetului.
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
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
          </CardContent>
          <CardFooter className="mt-6 grid gap-3">
            <Button type="submit" className="w-full" disabled={!signIn || pending}>
              {pending ? "Se conectează…" : "Continuă"}
            </Button>
            <p className="text-center text-sm text-muted-foreground">
              Nu aveți cont?{" "}
              <Link
                href="/sign-up"
                className="font-medium text-foreground underline underline-offset-4"
              >
                Creați unul
              </Link>
            </p>
          </CardFooter>
        </form>
      </Card>
    </main>
  );
}
