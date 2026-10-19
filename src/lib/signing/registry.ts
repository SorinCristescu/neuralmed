import { manualSignatureProvider } from "@/lib/signing/manual-provider";
import type { CredentialType, SignatureProvider } from "@/lib/signing/types";

// Picks the provider for a credential type. The agent (token on the cabinet
// workstation) and cloud_csc (remote signing) providers arrive in later
// phases; asking for one before then is a programming error, not a fallback
// to manual — a document that needed a qualified signature must never be
// issued as if it had been signed by hand.

const PROVIDERS: Partial<Record<CredentialType, SignatureProvider>> = {
  manual: manualSignatureProvider,
};

export function providerFor(type: CredentialType): SignatureProvider {
  const provider = PROVIDERS[type];
  if (!provider) {
    throw new Error(`Signature provider "${type}" is not available yet.`);
  }
  return provider;
}
