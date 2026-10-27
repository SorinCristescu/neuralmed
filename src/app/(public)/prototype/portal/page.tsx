import { PortalPrototype } from "./_proto/PortalPrototype";

// PROTOTYPE (#81), throwaway, never merged into main: the patient portal in
// three variants, on mock data, for the captain's review. Lives on the branch
// prototype/portal-81 only. See _proto/variants.tsx.

export const metadata = { title: "Prototip portal pacient", robots: { index: false, follow: false } };

export default async function PortalPrototypePage({
  searchParams,
}: {
  searchParams: Promise<{ variant?: string; frame?: string }>;
}) {
  const { variant, frame } = await searchParams;
  return <PortalPrototype initialVariant={variant ?? "B"} initialFrame={frame ?? "auto"} />;
}
