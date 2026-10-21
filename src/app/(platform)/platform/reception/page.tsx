import { ReceptionWorkbench } from "@/components/features/platform/reception/ReceptionWorkbench";
import { requirePlatformCap } from "@/lib/auth/platform-context";

export const metadata = { title: "Configurare recepție" };
export const dynamic = "force-dynamic";

// Configurare recepție (docs/plans/receptie-ai-v2.md §11): test the phone
// receptionist in text on the real voice code path, in Cabinet Test Recepție.
// superAdmin-only; requirePlatformCap 404s everyone else.
export default async function PlatformReceptionPage() {
  await requirePlatformCap("reception");
  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1 flex-col gap-4 p-8">
        <ReceptionWorkbench />
      </div>
    </main>
  );
}
