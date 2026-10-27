import Link from "next/link";

import { ProfileForm } from "@/components/features/portal/shell/ProfileForm";
import { getMyProfile } from "@/features/portal/server/actions";

/**
 * An account made on neuralmed.io that no cabinet has registered yet (#85):
 * it says so, and asks for the profile once. The cabinet that registers this
 * email receives the profile as a Propunere de modificare.
 */
export async function NotYetAPatient() {
  const profile = await getMyProfile();
  return (
    <>
      <div className="grid gap-1" data-doc="inca-nu-pacient">
        <h2 className="font-sans text-lg font-semibold leading-snug tracking-tight">Încă nu sunteți pacientul unui cabinet NeuralMed</h2>
        <p className="text-sm text-muted-foreground">
          Când un cabinet NeuralMed vă înregistrează cu adresa de email a acestui cont, fișa dumneavoastră apare aici, cu
          programările, rezumatele vizitelor și rețetele. Dacă la cabinet ați dat alt email, cereți-le să îl corecteze.
        </p>
      </div>
      {profile ? (
        <p className="text-sm text-muted-foreground">
          Profilul dumneavoastră este salvat. Îl trimitem cabinetului când vă leagă fișa. Îl puteți schimba din{" "}
          <Link href="/portal/profil" className="font-medium text-foreground underline underline-offset-4">
            Profil
          </Link>
          .
        </p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            Completați-vă profilul o singură dată. Cabinetul îl primește când vă leagă fișa și îl verifică înainte să-l treacă
            în fișă.
          </p>
          <ProfileForm profile={null} submitLabel="Salvează profilul" />
        </>
      )}
    </>
  );
}
