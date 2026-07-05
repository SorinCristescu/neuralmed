import { CreateCabinetForm } from "@/components/features/org/create-cabinet-form";
import {
  NMCard,
  NMCardContent,
  NMCardDescription,
  NMCardHeader,
  NMCardTitle,
} from "@/components/nm/card";

export const metadata = { title: "Organizație nouă" };

// Reached from the sidebar cabinet dropdown ("+ Organizație nouă").
export default function NewOrganizationPage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center p-8">
      <NMCard className="w-full max-w-sm">
        <NMCardHeader className="text-center">
          <NMCardTitle className="text-3xl">Organizație nouă</NMCardTitle>
          <NMCardDescription>
            Creați un cabinet nou — veți deveni proprietarul lui.
          </NMCardDescription>
        </NMCardHeader>
        <NMCardContent>
          <CreateCabinetForm />
        </NMCardContent>
      </NMCard>
    </main>
  );
}
