import type { Metadata } from "next";

import { ReceptionPage } from "@/components/features/marketing/pages/reception";

export const metadata: Metadata = {
  title: "Recepție",
  description:
    "Confirmări și mementouri pe e-mail, cu Confirm / Mut / Anulez. Programări din aplicația pacientului. Pe planul Premium, Recepția AI preia apelurile la care nu răspunde nimeni, în limba română.",
  openGraph: { title: "Recepție — NeuralMed", type: "website", locale: "ro_RO" },
};

export default function Page() {
  return <ReceptionPage />;
}
