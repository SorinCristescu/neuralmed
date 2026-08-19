import { KioskSurface } from "@/components/features/kiosk/KioskSurface";

import { kioskPoll } from "./actions";

// The only kiosk URL (W11 UI, plan phase E).
//
// ⚠️ ONE PAGE, FOUR STATES — not four routes. §6.5 step 3 requires "no
// navigation outside the session", and per-assignment routes would each have
// to re-derive liveness for themselves. One page means one place where "is
// this session still alive" is decided.

export default async function KioskPage() {
  // Rendered server-side so the first paint is already correct: a tablet must
  // never flash the previous state while a client poll catches up.
  const initial = await kioskPoll();
  return <KioskSurface initial={initial} />;
}
