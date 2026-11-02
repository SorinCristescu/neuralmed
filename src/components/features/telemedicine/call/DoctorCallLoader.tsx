"use client";

import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";

// The call runs only in the browser (docs.whereby.com, «Whereby in Next.js»).
const DoctorCallPanel = dynamic(() => import("./DoctorCallPanel"), {
  ssr: false,
  loading: () => <p className="p-4 font-mono text-xs text-[#9E9E9E]">Se pregătește apelul…</p>,
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The doctor's call dock (#253; layout A, Q-C1): beside the page on a wide
 * screen, floating over it on a tablet, while the URL carries
 * ?teleconsult=<appointment>. It lives in the practice layout, not in the
 * Fișa, so the call survives the page's navigations (opening the capture
 * with ?visit= re-renders the page under its loading boundary; #255).
 */
export function DoctorCallLoader() {
  const id = useSearchParams().get("teleconsult");
  if (!id || !UUID_RE.test(id)) return null;
  return (
    <aside
      aria-label="Teleconsultație"
      className="fixed bottom-4 right-4 z-40 h-[min(70dvh,560px)] w-[min(92vw,380px)] border border-border bg-[#0E0F12] lg:static lg:z-auto lg:h-auto lg:w-[min(34%,460px)] lg:shrink-0 lg:border-y-0 lg:border-r-0"
    >
      <DoctorCallPanel key={id} appointmentId={id} />
    </aside>
  );
}
