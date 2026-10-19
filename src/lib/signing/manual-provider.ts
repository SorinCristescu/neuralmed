import { sha256Hex } from "@/lib/signing/hash";
import type { SignatureProvider } from "@/lib/signing/types";

// The printed + handwritten path (brief §5.2). Not a degraded mode: it is how
// Romanian practices work today and stays legally valid after qualified
// signing ships. It "signs" by recording that the document was issued for a
// handwritten signature and stamp, and leaves the bytes exactly as rendered.

export const manualSignatureProvider: SignatureProvider = {
  id: "manual",

  capabilities() {
    return { levels: ["NONE"], formats: [], batch: true };
  },

  async beginSession(credentialId) {
    return { providerId: "manual", credentialId };
  },

  async sign({ documents, level, format }) {
    if (level !== "NONE" || format !== null) {
      throw new Error(
        `The manual provider records handwritten signatures only; it cannot produce ${level}/${format}.`,
      );
    }
    return documents.map((d) => ({
      id: d.id,
      bytes: d.bytes,
      level: "NONE" as const,
      format: null,
      unsignedHash: sha256Hex(d.bytes),
      signedHash: null,
      providerReference: null,
      timestampAuthority: null,
    }));
  },

  async verify() {
    // Nothing cryptographic to verify on a document signed on paper.
    return { status: "unverified", detail: "Semnătură olografă pe documentul tipărit." };
  },
};
