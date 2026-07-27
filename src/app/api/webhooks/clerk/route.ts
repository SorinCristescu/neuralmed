import { clerkClient } from "@clerk/nextjs/server";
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

    default:
      break;
  }

  return new Response("ok", { status: 200 });
}
