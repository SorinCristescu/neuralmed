"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { NMButton } from "@/components/nm/button";
import { NMField, NMInput, NMLabel } from "@/components/nm/input";
import {
  NMSelect,
  NMSelectContent,
  NMSelectItem,
  NMSelectTrigger,
  NMSelectValue,
} from "@/components/nm/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  inviteStaff,
  setStaffRole,
  setStaffSuspended,
  type StaffRow,
} from "@/features/platform/server/staff";
import { notify } from "@/lib/toast";

const ROLE_LABELS: Record<string, string> = {
  marketer: "Marketing",
  sales: "Vânzări",
  financial: "Financiar",
};
const ROLES = ["marketer", "sales", "financial"] as const;

export function StaffInvite({ staff }: { staff: StaffRow[] }) {
  const router = useRouter();
  const [email, setEmail] = React.useState("");
  const [role, setRole] = React.useState<(typeof ROLES)[number]>("sales");
  const [pending, setPending] = React.useState(false);

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    const result = await inviteStaff({ email, platformRole: role });
    setPending(false);
    if (!result.ok) {
      notify.error(result.error.message);
      return;
    }
    notify.success(
      result.data.status === "active"
        ? "Membru adăugat."
        : "Invitație trimisă.",
    );
    setEmail("");
    router.refresh();
  }

  async function changeRole(staffId: string, next: string) {
    const result = await setStaffRole({
      staffId,
      platformRole: next as (typeof ROLES)[number],
    });
    if (!result.ok) notify.error(result.error.message);
    else router.refresh();
  }

  async function toggleSuspended(staffId: string, suspended: boolean) {
    const result = await setStaffSuspended({ staffId, suspended });
    if (!result.ok) notify.error(result.error.message);
    else router.refresh();
  }

  return (
    <div className="flex flex-col gap-6">
      <form onSubmit={handleInvite} className="flex flex-wrap items-end gap-3">
        <NMField>
          <NMLabel htmlFor="staff-email">Email</NMLabel>
          <NMInput
            id="staff-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="coleg@neuralmed.ro"
            className="w-64"
          />
        </NMField>
        <NMSelect value={role} onValueChange={(v) => setRole(v as typeof role)}>
          <NMSelectTrigger className="w-44">
            <NMSelectValue placeholder="Rol" />
          </NMSelectTrigger>
          <NMSelectContent>
            {ROLES.map((r) => (
              <NMSelectItem key={r} value={r}>
                {ROLE_LABELS[r]}
              </NMSelectItem>
            ))}
          </NMSelectContent>
        </NMSelect>
        <NMButton type="submit" disabled={pending}>
          Invită
        </NMButton>
      </form>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Email</TableHead>
            <TableHead>Rol</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Acțiuni</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {staff.map((s) => (
            <TableRow key={s.id}>
              <TableCell className="font-medium">{s.email}</TableCell>
              <TableCell>
                <NMSelect
                  value={s.platformRole}
                  onValueChange={(v) => changeRole(s.id, v)}
                >
                  <NMSelectTrigger className="w-40">
                    <NMSelectValue />
                  </NMSelectTrigger>
                  <NMSelectContent>
                    {ROLES.map((r) => (
                      <NMSelectItem key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </NMSelectItem>
                    ))}
                  </NMSelectContent>
                </NMSelect>
              </TableCell>
              <TableCell>{s.status}</TableCell>
              <TableCell className="text-right">
                <NMButton
                  variant="ghost"
                  onClick={() =>
                    toggleSuspended(s.id, s.status !== "suspended")
                  }
                >
                  {s.status === "suspended" ? "Reactivează" : "Suspendă"}
                </NMButton>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
