"use client";

import * as React from "react";

import type { DemoIdentity } from "@/lib/demo/identity";

// Demo deployment: who the visitor "is" (persona) and the demo cabinet,
// handed down by the practice layout. Read through useUserView /
// useOrganizationView, never directly by pages.
const Ctx = React.createContext<DemoIdentity | null>(null);

export function DemoIdentityProvider({
  value,
  children,
}: {
  value: DemoIdentity | null;
  children: React.ReactNode;
}) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useDemoIdentity(): DemoIdentity | null {
  return React.useContext(Ctx);
}
