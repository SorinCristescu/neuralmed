"use client";

import { useOrganization, useUser } from "@clerk/nextjs";
import { useRouter } from "next/navigation";

import { useDemoIdentity } from "@/components/features/demo/DemoIdentity";
import { renameDemoCabinet, updateDemoProfile } from "@/features/demo/server/actions";

// The signed-in user and the active organisation, as the screens see them.
// Real app: Clerk, unchanged. Demo deployment: the active persona and the
// demo cabinet (docs/plans/cabinet-demo.md), so Profil and Organizație look
// exactly like the real app and never touch the visitor's real account.
//
// NEXT_PUBLIC_DEMO_MODE is a build-time constant, so each build picks one
// implementation once and the hook order never changes.

const IS_DEMO = process.env.NEXT_PUBLIC_DEMO_MODE === "1";

/** Clerk-shaped error, so existing readClerkError() handling shows it. */
function demoRefusal(message: string) {
  return { errors: [{ message, longMessage: message }] };
}

export type UserView = {
  firstName: string | null;
  lastName: string | null;
  fullName: string | null;
  imageUrl: string;
  unsafeMetadata: Record<string, unknown>;
  primaryEmailAddress: { emailAddress: string } | null;
  update(params: {
    firstName?: string;
    lastName?: string;
    unsafeMetadata?: Record<string, unknown>;
  }): Promise<unknown>;
  setProfileImage(params: { file: File }): Promise<unknown>;
  delete(): Promise<unknown>;
};

function useClerkUserView(): { isLoaded: boolean; user: UserView | null } {
  const { isLoaded, user } = useUser();
  return { isLoaded, user: user ?? null };
}

function useDemoUserView(): { isLoaded: boolean; user: UserView | null } {
  const identity = useDemoIdentity();
  const router = useRouter();
  if (!identity) return { isLoaded: true, user: null };
  const p = identity.persona;
  const user: UserView = {
    firstName: p.firstName,
    lastName: p.lastName,
    fullName: p.fullName,
    imageUrl: p.imageUrl,
    unsafeMetadata: { contactPhone: p.phone },
    primaryEmailAddress: { emailAddress: p.email },
    async update(params) {
      const phone = params.unsafeMetadata?.contactPhone;
      const r = await updateDemoProfile({
        firstName: params.firstName ?? p.firstName,
        lastName: params.lastName ?? p.lastName,
        ...(typeof phone === "string" ? { phone } : {}),
      });
      if (!r.ok) throw demoRefusal(r.error);
      router.refresh();
    },
    async setProfileImage() {
      throw demoRefusal("În cabinetul demo, fotografia de profil nu se schimbă.");
    },
    async delete() {
      throw demoRefusal("Contul unui membru demo nu poate fi șters.");
    },
  };
  return { isLoaded: true, user };
}

export const useUserView = IS_DEMO ? useDemoUserView : useClerkUserView;

export type InvitationView = {
  id: string;
  emailAddress: string;
  role: string;
  revoke(): Promise<unknown>;
};

export type OrganizationView = {
  isLoaded: boolean;
  organization: {
    name: string;
    imageUrl: string;
    update(params: { name: string }): Promise<unknown>;
    setLogo(params: { file: File }): Promise<unknown>;
  } | null | undefined;
  invitations: { data?: InvitationView[]; revalidate?: () => unknown } | null | undefined;
  memberships:
    | {
        data?: { role: string; publicUserData?: { userId?: string | null } | null }[];
        revalidate?: () => unknown;
      }
    | null
    | undefined;
};

function useClerkOrganizationView(): OrganizationView {
  return useOrganization({
    invitations: { infinite: true },
    memberships: { infinite: true },
  });
}

function useDemoOrganizationView(): OrganizationView {
  const identity = useDemoIdentity();
  const router = useRouter();
  // Read-only: the real cabinet's logo, if one was uploaded, so the demo
  // looks like the visitor's own cabinet.
  const { organization: clerkOrg } = useOrganization();
  if (!identity) return { isLoaded: true, organization: null, invitations: null, memberships: null };
  const c = identity.cabinet;
  return {
    isLoaded: true,
    organization: {
      name: c.name,
      imageUrl: clerkOrg?.hasImage ? clerkOrg.imageUrl : c.imageUrl,
      async update({ name }) {
        const r = await renameDemoCabinet(name);
        if (!r.ok) throw demoRefusal(r.error);
        router.refresh();
      },
      async setLogo() {
        throw demoRefusal("În cabinetul demo, sigla nu se schimbă.");
      },
    },
    invitations: { data: [], revalidate: () => undefined },
    memberships: {
      data: c.ownerClerkId ? [{ role: "org:owner", publicUserData: { userId: c.ownerClerkId } }] : [],
      revalidate: () => undefined,
    },
  };
}

export const useOrganizationView = IS_DEMO ? useDemoOrganizationView : useClerkOrganizationView;
