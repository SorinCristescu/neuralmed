import { AccessEndedScreen, accessEndedReason } from "@/components/features/demo/AccessEndedScreen";
import { isDemo } from "@/lib/demo/mode";

export const metadata = { title: "Acces demo" };

// Where a prospect lands when their demo access no longer works
// (AccessEndedScreen). The real app's /demo/acces sends them here on the
// demo deployment; on the demo, the Contact page is on the real app.
export default async function DemoAccessStopped({
  searchParams,
}: {
  searchParams: Promise<{ motiv?: string }>;
}) {
  const { motiv } = await searchParams;
  const main = isDemo() ? (process.env.NEXT_PUBLIC_MAIN_APP_URL?.replace(/\/+$/, "") ?? "") : "";
  return <AccessEndedScreen reason={accessEndedReason(motiv)} contactUrl={`${main}/contact#demo`} />;
}
