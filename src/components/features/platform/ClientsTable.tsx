import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { ClientRow } from "@/features/platform/server/clients";
import { STEP_LABELS, type OnboardingState } from "@/features/onboarding/steps";

function statusLabel(state: string): string {
  return STEP_LABELS[state as OnboardingState] ?? state;
}

export function ClientsTable({ clients }: { clients: ClientRow[] }) {
  if (clients.length === 0) {
    return (
      <p className="font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
        Niciun client încă.
      </p>
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Status</TableHead>
          <TableHead>Nume</TableHead>
          <TableHead>Contact</TableHead>
          <TableHead>Oraș</TableHead>
          <TableHead className="text-right">Membri</TableHead>
          <TableHead className="w-10" />
        </TableRow>
      </TableHeader>
      <TableBody>
        {clients.map((c) => (
          <TableRow key={c.id}>
            <TableCell>
              <Badge
                variant={c.onboardingState === "active" ? "default" : "secondary"}
              >
                {statusLabel(c.onboardingState)}
              </Badge>
            </TableCell>
            <TableCell className="font-medium">
              {c.name}
              <span className="block text-xs text-muted-foreground">
                {c.specialty}
              </span>
            </TableCell>
            <TableCell className="text-sm text-muted-foreground">
              {c.contactEmail || c.contactPhone || "—"}
            </TableCell>
            <TableCell className="text-sm text-muted-foreground">
              {[c.city, c.county].filter(Boolean).join(", ") || "—"}
            </TableCell>
            <TableCell className="text-right tabular-nums">
              {c.memberCount}
            </TableCell>
            <TableCell>
              <Link
                href={`/platform/clients/${c.id}`}
                aria-label={`Detalii ${c.name}`}
                className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <ArrowUpRight className="size-4" aria-hidden />
              </Link>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
