import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DeletePracticeCard } from "@/components/features/platform/DeletePracticeCard";
import { ReceptionActivationToggle } from "@/components/features/platform/ReceptionActivationToggle";
import type { ClientDetail as ClientDetailData } from "@/features/platform/server/clients";
import { STEP_LABELS, type OnboardingState } from "@/features/onboarding/steps";

function Field({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="font-mono text-[0.7rem] uppercase tracking-[0.04em] text-muted-foreground">
        {label}
      </span>
      <span className="text-sm">{value || "—"}</span>
    </div>
  );
}

export function ClientDetail({
  data,
  canDelete = false,
}: {
  data: ClientDetailData;
  /** superAdmin only: «Șterge cabinetul» (0104). */
  canDelete?: boolean;
}) {
  const { practice, members, telephony } = data;
  const address =
    [practice.addressLine, practice.city, practice.county, practice.postalCode]
      .filter(Boolean)
      .join(", ") || null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-3">
        <h1 className="font-mono text-sm font-medium uppercase tracking-[0.04em]">
          {practice.name}
        </h1>
        <Badge
          variant={practice.onboardingState === "active" ? "default" : "secondary"}
        >
          {STEP_LABELS[practice.onboardingState as OnboardingState] ??
            practice.onboardingState}
        </Badge>
      </div>

      <Card className="grid grid-cols-2 gap-4 p-4 sm:grid-cols-3">
        <Field label="Specialitate" value={practice.specialty} />
        <Field label="Abonament" value={practice.subscriptionTier} />
        <Field label="Email contact" value={practice.contactEmail} />
        <Field label="Telefon contact" value={practice.contactPhone} />
        <Field label="Adresă" value={address} />
      </Card>

      <Card className="p-4">
        <ReceptionActivationToggle practiceId={practice.id} telephony={telephony} />
      </Card>

      <div className="flex flex-col gap-2">
        <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
          Membri ({members.length})
        </h2>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nume</TableHead>
              <TableHead>Funcție clinică</TableHead>
              <TableHead>Administrator</TableHead>
              <TableHead>Specialitate</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {members.map((m) => (
              <TableRow key={m.id}>
                <TableCell className="font-medium">{m.displayName}</TableCell>
                <TableCell>{m.role}</TableCell>
                <TableCell>{m.isAdmin ? "Da" : "—"}</TableCell>
                <TableCell className="text-muted-foreground">
                  {m.specialty || "—"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {canDelete && <DeletePracticeCard practiceId={practice.id} name={practice.name} />}
    </div>
  );
}
