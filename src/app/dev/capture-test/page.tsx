import { notFound } from "next/navigation";

import { CaptureTestClient } from "./CaptureTestClient";

// TASK-030 must run on the DEPLOYED app on a real iPhone, so unlike the
// other /dev pages this one stays reachable in production — but only behind
// an explicit opt-in flag. Uploads additionally require a signed-in practice
// member (see actions.ts).
export default function CaptureTestPage() {
  if (
    process.env.NODE_ENV === "production" &&
    process.env.CAPTURE_TEST_ENABLED !== "1"
  ) {
    notFound();
  }
  return <CaptureTestClient />;
}
