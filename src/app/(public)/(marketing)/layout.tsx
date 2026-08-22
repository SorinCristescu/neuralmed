import * as React from "react";

import { MarketingShell } from "@/components/features/marketing/shell";

// Every public marketing page shares the same chrome + scoped palette.
// Auth, demo-redirect and patient-link routes sit outside this group.
export default function MarketingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <MarketingShell>{children}</MarketingShell>;
}
