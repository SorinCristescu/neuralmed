import { auth } from "@clerk/nextjs/server";

// Structural guard for the whole (practice) group: even if a new page's URL
// is missing from the proxy route matcher, it can never render for an
// unauthenticated visitor. Org-membership routing stays in src/proxy.ts.
export default async function PracticeLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const { isAuthenticated, redirectToSignIn } = await auth();
  if (!isAuthenticated) {
    return redirectToSignIn();
  }
  return children;
}
