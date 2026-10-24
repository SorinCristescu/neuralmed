"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";

import { FilterSelect } from "@/components/features/platform/TableFilters";
import {
  PATIENT_EMAIL_OUTCOME_LABEL,
  PATIENT_EMAIL_OUTCOMES,
  type PatientEmailOutcome,
} from "@/features/notifications/patient-email-kinds";

// Platformă › Emailuri filters. The log is filtered on the server, so the
// URL is the state and a dropdown applies at once.
export function PatientEmailLogFilters({
  cabinets,
  cabinet,
  result,
}: {
  cabinets: { id: string; name: string }[];
  cabinet: string;
  result: "all" | PatientEmailOutcome;
}) {
  const router = useRouter();
  const pathname = usePathname();

  const apply = React.useCallback(
    (next: { cabinet?: string; result?: string }) => {
      const v = { cabinet, result, ...next };
      const params = new URLSearchParams();
      if (v.cabinet !== "all") params.set("cabinet", v.cabinet);
      if (v.result !== "all") params.set("result", v.result);
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname);
    },
    [cabinet, result, pathname, router],
  );

  const cabinetIds = ["all", ...cabinets.map((c) => c.id)];
  const cabinetLabels: Record<string, string> = {
    all: "Toate",
    ...Object.fromEntries(cabinets.map((c) => [c.id, c.name])),
  };

  return (
    <div className="grid shrink-0 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <FilterSelect
        id="emails-cabinet"
        label="Cabinet"
        options={cabinetIds}
        labels={cabinetLabels}
        value={cabinet}
        onChange={(v) => apply({ cabinet: v })}
      />
      <FilterSelect
        id="emails-result"
        label="Rezultat"
        options={["all", ...PATIENT_EMAIL_OUTCOMES] as const}
        labels={{ all: "Toate", ...PATIENT_EMAIL_OUTCOME_LABEL }}
        value={result}
        onChange={(v) => apply({ result: v })}
      />
    </div>
  );
}
