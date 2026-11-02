"use client";

import dynamic from "next/dynamic";

// The call runs only in the browser (docs.whereby.com, «Whereby in Next.js»).
const DoctorCallPanel = dynamic(() => import("./DoctorCallPanel"), {
  ssr: false,
  loading: () => <p className="p-4 font-mono text-xs text-[#9E9E9E]">Se pregătește apelul…</p>,
});

/** Layout A (Q-C1): beside the Fișa on a wide screen, floating over it on a tablet. */
export function DoctorCallLoader({ appointmentId, patientName }: { appointmentId: string; patientName: string }) {
  return (
    <aside
      aria-label="Teleconsultație"
      className="fixed bottom-4 right-4 z-40 h-[min(70dvh,560px)] w-[min(92vw,380px)] border border-border bg-[#0E0F12] lg:static lg:z-auto lg:h-auto lg:w-[min(34%,460px)] lg:shrink-0 lg:border-y-0 lg:border-r-0"
    >
      <DoctorCallPanel appointmentId={appointmentId} patientName={patientName} />
    </aside>
  );
}
