import { clerkClient } from "@clerk/nextjs/server";
import { Webhook } from "svix";

import { sendViaResend } from "@/features/notifications/server/email";
import { verificationCodeEmail } from "@/lib/email/verification-code";
import {
  removeMember,
  upsertMember,
  upsertPractice,
} from "@/features/onboarding/server/sync";

// Clerk webhook (svix-signed) → tier1 sync. Unsigned or badly signed
// requests are rejected with 401 before any payload parsing (PRD § Security
// Considerations: all webhook routes reject unsigned requests).

type ClerkEvent = {
  type: string;
  data: Record<string, unknown>;
};

function displayNameFrom(userData: Record<string, unknown> | undefined) {
  if (!userData) return "Membru";
  const first = (userData.first_name as string) ?? "";
  const last = (userData.last_name as string) ?? "";
  const full = `${first} ${last}`.trim();
  return full || ((userData.identifier as string) ?? "Membru");
}

// The code is in the template data (otp_code); Clerk's own subject
// "{code} is your verification code" is the fallback.
async function deliverVerificationCode(data: Record<string, unknown>): Promise<boolean> {
  const to = typeof data.to_email_address === "string" ? data.to_email_address : null;
  const vars = (data.data ?? {}) as Record<string, unknown>;
  const code =
    (typeof vars.otp_code === "string" && vars.otp_code) ||
    (typeof data.subject === "string" && data.subject.match(/\b(\d{6})\b/)?.[1]) ||
    null;
  if (!to || !code) {
    console.error("[clerk-webhook] email.created without recipient or code");
    return true; // nothing to retry
  }
  const requestedFrom = [vars.requested_by, vars.requested_from]
    .filter((v): v is string => typeof v === "string" && v.trim() !== "")
    .join(", ");
  const email = verificationCodeEmail({
    code,
    requestedFrom: requestedFrom || null,
    assetBase: process.env.APP_URL ?? process.env.NEXT_PUBLIC_APP_URL,
  });
  return sendViaResend({ to, subject: email.subject, text: email.text, html: email.html }).catch(() => false);
}

export async function POST(req: Request) {
  const secret = process.env.CLERK_WEBHOOK_SECRET;
  if (!secret) {
    return new Response("webhook secret not configured", { status: 500 });
  }

  const payload = await req.text();
  const headers = {
    "svix-id": req.headers.get("svix-id") ?? "",
    "svix-timestamp": req.headers.get("svix-timestamp") ?? "",
    "svix-signature": req.headers.get("svix-signature") ?? "",
  };

  let event: ClerkEvent;
  try {
    event = new Webhook(secret).verify(payload, headers) as ClerkEvent;
  } catch {
    return new Response("invalid signature", { status: 401 });
  }

  const data = event.data;
  switch (event.type) {
    case "organization.created":
    case "organization.updated":
      await upsertPractice({
        clerkOrgId: data.id as string,
        name: (data.name as string) ?? "Cabinet",
      });
      break;

    case "organizationMembership.created":
    case "organizationMembership.updated": {
      const org = data.organization as Record<string, unknown>;
      const userData = data.public_user_data as Record<string, unknown>;
      const clerkUserId = userData.user_id as string;

      // Invited members carry their clinical role + specialty on the
      // invitation's public metadata, which Clerk merges into the user on
      // accept — fetch it so the members row lands with clinical_role
      // already set (TASK-025). Absent on plain membership syncs (role
      // changes, re-invites without metadata), so upsertMember must not
      // clobber an existing clinical_role when these are missing.
      let clinicalRole: "physician" | "assistant" | "receptionist" | undefined;
      let specialty: string | null = null;
      try {
        const clerk = await clerkClient();
        const user = await clerk.users.getUser(clerkUserId);
        const roleValue = user.publicMetadata?.clinicalRole;
        if (
          roleValue === "physician" ||
          roleValue === "assistant" ||
          roleValue === "receptionist"
        ) {
          clinicalRole = roleValue;
        }
        const specialtyValue = user.publicMetadata?.specialty;
        if (typeof specialtyValue === "string" && specialtyValue) {
          specialty = specialtyValue;
        }
      } catch {
        // Metadata lookup is best-effort; the wizard's operational step can
        // still set clinical_role/specialty later.
      }

      await upsertMember({
        clerkOrgId: org.id as string,
        clerkUserId,
        clerkRole: data.role as string,
        displayName: displayNameFrom(userData),
        clinicalRole,
        specialty,
      });
      break;
    }

    case "organizationMembership.deleted": {
      const org = data.organization as Record<string, unknown>;
      const userData = data.public_user_data as Record<string, unknown>;
      await removeMember({
        clerkOrgId: org.id as string,
        clerkUserId: userData.user_id as string,
      });
      break;
    }

    case "user.created":
      // Users exist in tier1 only through org memberships (patients never
      // get member rows). Acknowledged, nothing to sync yet.
      break;

    case "email.created": {
      // Clerk e-mails we deliver ourselves (the template's "Delivered by
      // Clerk" is off): the verification code, in Romanian on the NeuralMed
      // frame, through Resend. A failed send answers 500 so Svix retries.
      if (data.delivered_by_clerk !== false || data.slug !== "verification_code") break;
      const delivered = await deliverVerificationCode(data);
      if (!delivered) return new Response("email not sent", { status: 500 });
      break;
    }

    default:
      break;
  }

  return new Response("ok", { status: 200 });
}
