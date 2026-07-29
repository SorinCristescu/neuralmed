import { notFound, redirect } from "next/navigation";

import { getDraft } from "@/features/scribe/server/actions";

export const metadata = { title: "Consultație" };

// A visit no longer has a page of its own — it renders inside the patient
// record's "Istoric vizite" tab, so the patient's identity stays on screen
// while the consultation is open. This route survives only as a redirect,
// because visits are linked to by id alone from places that do not know the
// patient: the dashboard review queue, notification deep-links, and
// StartVisitButton right after a capture begins.
export default async function VisitPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ manual?: string }>;
}) {
  const [{ id }, { manual }] = await Promise.all([params, searchParams]);

  // getDraft is the same authorization gate the surface itself uses (owning
  // physician only), so an unauthorized visit 404s here rather than bouncing
  // the caller into a patient record they may not be allowed to open.
  const result = await getDraft({ visitId: id });
  if (!result.ok) {
    if (
      result.error.code === "GONE" ||
      result.error.code === "VALIDATION" ||
      result.error.code === "FORBIDDEN"
    ) {
      notFound();
    }
    throw new Error(result.error.message);
  }

  const params_ = new URLSearchParams({ visit: id });
  if (manual === "1") params_.set("manual", "1");
  redirect(`/patients/${result.data.visit.patientId}?${params_}`);
}
