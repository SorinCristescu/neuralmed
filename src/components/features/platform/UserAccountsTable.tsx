import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { UserAccountRow } from "@/features/accounts/server/user-accounts";

export function UserAccountsTable({ users }: { users: UserAccountRow[] }) {
  if (users.length === 0) {
    return (
      <p className="font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
        Niciun utilizator găsit.
      </p>
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Nume</TableHead>
          <TableHead>Contact</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Consimțământ contact</TableHead>
          <TableHead>Înregistrat</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {users.map((u) => (
          <TableRow key={u.id}>
            <TableCell className="font-medium">{u.fullName}</TableCell>
            <TableCell className="text-sm text-muted-foreground">
              {u.email || u.phone || "—"}
            </TableCell>
            <TableCell>
              <Badge variant={u.status === "active" ? "default" : "secondary"}>
                {u.status}
              </Badge>
            </TableCell>
            <TableCell>{u.contactConsent ? "Da" : "—"}</TableCell>
            <TableCell className="text-sm text-muted-foreground tabular-nums">
              {u.createdAt.toLocaleDateString("ro-RO")}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
