import { currentUser } from "@clerk/nextjs/server";

import { PortalScreen } from "@/components/features/portal/shell/PortalScreen";
import { Avatar, colorOf, List, relationLabel, Row, Section } from "@/components/features/portal/shell/pieces";
import { ThemeChoice } from "@/components/features/portal/shell/PortalTheme";
import { SignOut } from "@/components/features/portal/shell/SignOut";
import { getPortalFamily } from "@/features/portal/server/actions";

export const metadata = { title: "Profil" };

// The account (#142): who is signed in, the people and cabinets it sees, the
// look, signing out. The patient's own details and their correction come with
// #85.

export default async function PortalProfile() {
  const [user, family] = await Promise.all([currentUser(), getPortalFamily()]);
  const email = user?.emailAddresses.find((e) => e.id === user.primaryEmailAddressId)?.emailAddress ?? null;
  const self = family.find((p) => p.relation === "self");
  const cabinets = [...new Map(family.flatMap((p) => p.practices).map((c) => [c.id, c])).values()];

  return (
    <PortalScreen title="Profil" section={{ label: "Profil", href: "/portal/profil" }}>
      <div className="flex items-center gap-3 rounded-[var(--r-card)] border border-border-muted bg-card p-4 lg:border-border">
        <Avatar name={self?.fullName ?? email ?? "Cont"} color={self ? colorOf(family, self.id) : undefined} />
        <div className="grid min-w-0">
          <span className="truncate font-sans text-base font-semibold">{self?.fullName ?? "Contul meu"}</span>
          {email && <span className="truncate font-mono text-xs text-muted-foreground">{email}</span>}
        </div>
      </div>

      {family.length > 0 && (
        <Section title="Persoane">
          <List>
            {family.map((p) => (
              <Row key={p.id} leading={<Avatar name={p.fullName} color={colorOf(family, p.id)} />} title={p.fullName} subtitle={relationLabel(p)} href={`/portal/persoana/${p.id}`} />
            ))}
          </List>
        </Section>
      )}

      {cabinets.length > 0 && (
        <Section title="Cabinete">
          <List>
            {cabinets.map((c) => (
              <Row key={c.id} title={c.name} />
            ))}
          </List>
        </Section>
      )}

      {self && (
        <Section title="Ce ați declarat">
          <List>
            <Row title="Declarațiile mele" subtitle="Alergii, medicație și suplimente spuse medicului" href="/portal/declaratii" />
          </List>
        </Section>
      )}

      <Section title="Aspect">
        <ThemeChoice />
      </Section>

      <List>
        <SignOut />
      </List>
    </PortalScreen>
  );
}
