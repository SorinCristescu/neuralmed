import { SignUpFlow } from "@/components/features/auth/SignUpFlow";
import { signUpStart } from "@/features/auth/sign-up-start";

// Sign-up (ticket #85): «Sunt pacient» or «Sunt cabinet sau medic» first;
// an invitation into a cabinet skips the question.
export default async function SignUpPage({
  searchParams,
}: {
  searchParams: Promise<{ __clerk_ticket?: string | string[]; ca?: string | string[] }>;
}) {
  return <SignUpFlow start={signUpStart(await searchParams)} />;
}
