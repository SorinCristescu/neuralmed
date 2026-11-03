import { currentUser } from "@clerk/nextjs/server";

import { PortalScreen } from "@/components/features/portal/shell/PortalScreen";
import { Avatar, colorOf, List, relationLabel, Row, Section } from "@/components/features/portal/shell/pieces";
import { ProfileForm } from "@/components/features/portal/shell/ProfileForm";
import { ThemeChoice } from "@/components/features/portal/shell/PortalTheme";
import { SignOut } from "@/components/features/portal/shell/SignOut";
import { PortalNotifications } from "@/components/features/portal/shell/PortalNotifications";
import { getMyProfile, getPortalFamily } from "@/features/portal/server/actions";
import { getMyNotificationPrefs } from "@/features/portal/server/push-actions";
import { DEMO_PROFILE_READ_ONLY } from "@/features/portal/demo";
import { isDemo } from "@/lib/demo/mode";
import { DEMO_PATIENT } from "@/lib/demo/personas";

export const metadata = { title: "Profil" };

// The account (#142): who is signed in, the people and cabinets it sees, the
// look, signing out. «Datele mele» (#85): the profile the cabinets receive as
// a Propunere de modificare; a change is sent to them again.

export default async function PortalProfile() {
  // The demo Pacient (#95) has no Clerk account: its e-mail is the seed's.
  const demo = isDemo();
  const [user, family, profile, prefs] = await Promise.all([demo ? null : currentUser(), getPortalFamily(), getMyProfile(), getMyNotificationPrefs()]);
  const email = demo ? DEMO_PATIENT.email : (user?.emailAddresses.find((e) => e.id === user.primaryEmailAddressId)?.emailAddress ?? null);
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

      <Section title="Datele mele">
        <div className="grid gap-3 rounded-[var(--r-card)] border border-border-muted bg-card p-4 lg:border-border">
          <p className="text-sm text-muted-foreground">
            Cabinetele primesc aceste date ca propunere și le verifică înainte să le treacă în fișă. O schimbare ajunge din nou la
            ele.
          </p>
          {demo ? (
            <p className="text-sm" data-doc="profil-demo">{DEMO_PROFILE_READ_ONLY}</p>
          ) : (
            <ProfileForm profile={profile} submitLabel={profile ? "Trimite schimbările" : "Salvează profilul"} />
          )}
        </div>
      </Section>

      {self && (
        <Section title="Ce ați declarat">
          <List>
            <Row title="Declarațiile mele" subtitle="Alergii, medicație și suplimente spuse medicului" href="/portal/declaratii" />
          </List>
        </Section>
      )}

      {prefs && (
        <Section title="Notificări">
          <PortalNotifications prefs={prefs} />
        </Section>
      )}

      <Section title="Aspect">
        <ThemeChoice />
      </Section>

      {!demo && (
        <List>
          <SignOut />
        </List>
      )}
    </PortalScreen>
  );
}
