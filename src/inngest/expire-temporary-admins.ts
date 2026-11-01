import { clerkClient } from "@clerk/nextjs/server";

import { expireTemporaryAdmins } from "@/features/onboarding/server/members";
import { isDemo } from "@/lib/demo/mode";

import { inngest } from "./client";

// Daily (#178): admin grants given „până la” a date end. The DB first, then
// the Clerk org role — never from the demo app, which shares the real Clerk
// instance and whose cabinets are not real organizations.
export const expireTemporaryAdminsJob = inngest.createFunction(
  {
    id: "expire-temporary-admins",
    retries: 2,
    triggers: [{ cron: "TZ=Europe/Bucharest 0 1 * * *" }, { event: "members/admins.expire" }],
  },
  async ({ step }) =>
    step.run("expire", () =>
      expireTemporaryAdmins(new Date(), async ({ clerkOrgId, clerkUserId }) => {
        if (isDemo()) return;
        const clerk = await clerkClient();
        await clerk.organizations.updateOrganizationMembership({
          organizationId: clerkOrgId,
          userId: clerkUserId,
          role: "org:member",
        });
      }),
    ),
);
