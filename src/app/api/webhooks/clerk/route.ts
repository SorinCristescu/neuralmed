import { Webhook } from "svix";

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
      await upsertMember({
        clerkOrgId: org.id as string,
        clerkUserId: userData.user_id as string,
        clerkRole: data.role as string,
        displayName: displayNameFrom(userData),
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

    default:
      break;
  }

  return new Response("ok", { status: 200 });
}
