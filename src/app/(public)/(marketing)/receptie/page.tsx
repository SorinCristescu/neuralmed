import type { Metadata } from "next";

import { ReceptionPage } from "@/components/features/marketing/pages/reception";

export const metadata: Metadata = {
  title: "Recepție",
  description:
    "Confirmări și mementouri pe email, cu Confirm / Mut / Anulez. Programări din aplicația pacientului. Pe Premium, Recepția AI preia apelurile la care nu răspunde nimeni, în română.",
  openGraph: { title: "Recepție — NeuralMed", type: "website", locale: "ro_RO" },
};

export default function Page() {
  return <ReceptionPage />;
}
