// Kiosk shell (W11 UI, plan phase E).
//
// ⚠️ DELIBERATELY EMPTY OF CHROME. §6.5 step 3: "no navigation outside the
// session". The cheapest way to guarantee that is for there to be nowhere to
// navigate — no sidebar, no breadcrumbs, no links, no back affordance. A
// waiting-room tablet is handed to a stranger; every control on it is a door.
//
// ⚠️ NOT the (public) group. That group shares the root chrome and is
// genuinely public; a separate group gives the kiosk its own structural
// boundary, the same role src/app/(practice)/layout.tsx describes for itself —
// "even if a new page's URL is missing from the proxy route matcher, it can
// never render for an unauthenticated visitor".
//
// The device check is NOT here: the page itself renders four different states
// (unenrolled / idle / locked / live) and needs to know which. A layout that
// redirected on "no device" would make the enrolment screen unreachable.

// ⚠️ force-dynamic + no-store are load-bearing, not hygiene. Without them
// Next's router cache or the browser's bfcache can re-show the PREVIOUS
// patient's rendered forms after a session ends — §6.5 step 4's "no patient
// data remains on the device", defeated by a cache rather than by a bug.
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

export const metadata = { title: "Kiosk" };

export default function KioskLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <main className="flex min-h-screen flex-1 flex-col items-center justify-center bg-surface p-8">
      <div className="grid w-full max-w-2xl gap-6">{children}</div>
    </main>
  );
}
