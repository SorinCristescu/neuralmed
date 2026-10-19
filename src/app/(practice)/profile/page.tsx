"use client";

import * as React from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useClerk, useUser } from "@clerk/nextjs";
import { Download, LogOut } from "lucide-react";

import { useReportBreadcrumbTrail } from "@/components/features/nav/breadcrumb-tabs";
import { readClerkError } from "@/components/features/org/create-cabinet-form";
import {
  LanguageToggle,
  ThemeToggle,
  TooltipToggle,
} from "@/components/features/user/preferences";
import { NMButton } from "@/components/nm/button";
import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogFooter,
  NMDialogHeader,
  NMDialogTitle,
  NMDialogTrigger,
} from "@/components/nm/dialog";
import { NMField, NMInput, NMLabel } from "@/components/nm/input";
import {
  AssistantSettings,
  BillingSettings,
} from "@/components/features/settings/panels";
import { NotificationPrefsForm } from "@/components/features/notifications/NotificationPrefsForm";
import { MyCertificateSection } from "@/components/features/user/MyCertificateSection";
import { ParafaSection } from "@/components/features/user/ParafaSection";
import { getMyAssistantConfig } from "@/features/assistant/server/configActions";
import { getMyNotificationPrefs } from "@/features/notifications/server/prefsActions";
import { getBillingSnapshot } from "@/features/billing/server/actions";
import {
  NMTabs,
  NMTabsContent,
  NMTabsList,
  NMTabsTrigger,
} from "@/components/nm/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { formatRoPhone, isValidRoPhone } from "@/features/platform/demoSchema";
import { notify } from "@/lib/toast";

const TAB_LABELS: Record<string, string> = {
  "date-personale": "Date personale",
  preferinte: "Preferințe",
  notificari: "Notificări",
  asistent: "Asistent AI",
  cont: "Contul meu",
};

type AssistantConfig = NonNullable<
  Awaited<ReturnType<typeof getMyAssistantConfig>>
>;

type NotificationPrefsState = Awaited<
  ReturnType<typeof getMyNotificationPrefs>
>;

type BillingSnapshot = NonNullable<
  Awaited<ReturnType<typeof getBillingSnapshot>>
>;

// Profil personal — flat content sections, custom NM UI, no Clerk sheets.
export default function ProfilePage() {
  const { isLoaded, user } = useUser();
  const { signOut } = useClerk();
  const router = useRouter();

  const [tab, setTab] = React.useState("date-personale");
  const [firstName, setFirstName] = React.useState<string | null>(null);
  const [lastName, setLastName] = React.useState<string | null>(null);
  const [phone, setPhone] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const [deleteConfirm, setDeleteConfirm] = React.useState("");
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const avatarInputRef = React.useRef<HTMLInputElement>(null);

  // Abonament moved here from Setări — it is the account holder's plan. This
  // page is a client component, so the snapshot is fetched through the same
  // same server action the checkout flow uses; null means "not an admin"
  // and the tab simply never appears.
  // Asistent moved here from Setări — the assistant is configured per doctor.
  const [assistant, setAssistant] = React.useState<AssistantConfig | null>(
    null,
  );
  React.useEffect(() => {
    let live = true;
    void getMyAssistantConfig()
      .then((c) => live && setAssistant(c))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  // Notification routing — every member has it, so unlike the two below there
  // is nothing to gate the tab on; only the content waits for the fetch.
  const [notifications, setNotifications] =
    React.useState<NotificationPrefsState | null>(null);
  React.useEffect(() => {
    let live = true;
    void getMyNotificationPrefs()
      .then((n) => live && setNotifications(n))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const [billing, setBilling] = React.useState<BillingSnapshot | null>(null);
  React.useEffect(() => {
    let live = true;
    void getBillingSnapshot()
      .then((snap) => {
        if (live) setBilling(snap);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  useReportBreadcrumbTrail(TAB_LABELS[tab]);

  if (!isLoaded || !user) {
    return (
      <main className="flex flex-1 items-center justify-center p-8">
        <p className="font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
          Se încarcă…
        </p>
      </main>
    );
  }

  const first = firstName ?? user.firstName ?? "";
  const last = lastName ?? user.lastName ?? "";
  // Contact phone lives in unsafeMetadata: it is display/contact data, not an
  // auth identifier — Clerk phone-number identifiers require a verification
  // flow this page deliberately does not host.
  const storedPhone =
    typeof user.unsafeMetadata?.contactPhone === "string"
      ? user.unsafeMetadata.contactPhone
      : "";
  const phoneValue = phone ?? storedPhone;
  const email = user.primaryEmailAddress?.emailAddress ?? "";
  // Compared against what Clerk holds, not against the local state, which
  // starts null and falls back to the stored value — so an untouched form is
  // clean, and after a save Clerk's own values move and it goes clean again.
  const dirty =
    first !== (user.firstName ?? "") ||
    last !== (user.lastName ?? "") ||
    phoneValue !== storedPhone;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!user || pending) return;
    // Demo deployment: this is the visitor's REAL account (shared Clerk).
    if (process.env.NEXT_PUBLIC_DEMO_MODE === "1") {
      notify.warning("În cabinetul demo, datele contului dumneavoastră real nu se modifică.");
      return;
    }
    if (phoneValue.trim() && !isValidRoPhone(phoneValue)) {
      notify.error("Număr de telefon invalid (ex.: 0722 123 456).");
      return;
    }
    setPending(true);
    try {
      await user.update({
        firstName: first,
        lastName: last,
        unsafeMetadata: {
          ...user.unsafeMetadata,
          contactPhone: phoneValue.trim() ? formatRoPhone(phoneValue) : "",
        },
      });
      notify.success("Profilul a fost actualizat.");
      router.refresh();
    } catch (err) {
      notify.error(readClerkError(err));
    } finally {
      setPending(false);
    }
  }

  async function handleAvatar(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !user || pending) return;
    if (process.env.NEXT_PUBLIC_DEMO_MODE === "1") {
      notify.warning("În cabinetul demo, datele contului dumneavoastră real nu se modifică.");
      return;
    }
    if (!file.type.startsWith("image/") || file.size > 5 * 1024 * 1024) {
      notify.error("Fotografia trebuie să fie o imagine de max 5 MB.");
      return;
    }
    setPending(true);
    try {
      await user.setProfileImage({ file });
      notify.success("Fotografia a fost actualizată.");
      router.refresh();
    } catch (err) {
      notify.error(readClerkError(err));
    } finally {
      setPending(false);
    }
  }

  async function handleDelete() {
    if (!user || pending || deleteConfirm !== "ȘTERGE") return;
    setPending(true);
    try {
      await user.delete();
      window.location.href = "/";
    } catch (err) {
      notify.error(readClerkError(err));
      setPending(false);
    }
  }

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <NMTabs
        value={tab}
        onValueChange={setTab}
        className="flex flex-1 flex-col"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-4 bg-background px-8 pt-6">
          <NMTabsList>
            <NMTabsTrigger value="date-personale">Date personale</NMTabsTrigger>
            <NMTabsTrigger value="preferinte">Preferințe</NMTabsTrigger>
            {/* Unconditional: every member has notification prefs, and a tab
                that appeared a beat late would be worse than one that waits. */}
            <NMTabsTrigger value="notificari">Notificări</NMTabsTrigger>
            {assistant && (
              <NMTabsTrigger value="asistent">Asistent AI</NMTabsTrigger>
            )}
            {billing && <NMTabsTrigger value="cont">Contul meu</NMTabsTrigger>}
          </NMTabsList>
          <Tooltip>
            <TooltipTrigger asChild>
              <NMButton
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => signOut({ redirectUrl: "/" })}
              >
                <LogOut aria-hidden />
                Deconectare
              </NMButton>
            </TooltipTrigger>
            {/* The button's own text says WHAT it does, so the hint says what
                it costs — a tooltip that only repeats its trigger is noise. */}
            <TooltipContent side="left" sideOffset={8}>
              Închideți sesiunea pe acest dispozitiv
            </TooltipContent>
          </Tooltip>
        </div>

        <NMTabsContent
          value="date-personale"
          className="flex flex-col gap-6 p-8 pt-6 [&>section:first-of-type]:border-t-0 [&>section:first-of-type]:pt-0"
        >
          <section className="grid max-w-xl gap-4 border-t border-border-muted pt-6">
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => avatarInputRef.current?.click()}
                disabled={pending}
                className="flex size-16 shrink-0 items-center justify-center overflow-hidden border border-border bg-card transition-colors duration-150 ease-out hover:bg-surface-card disabled:cursor-default"
                aria-label="Schimbă fotografia"
              >
                <Image
                  src={user.imageUrl}
                  alt="Fotografie de profil"
                  width={64}
                  height={64}
                  unoptimized
                  className="size-full object-cover"
                />
              </button>
              <NMLabel>Click pe fotografie pentru a o schimba</NMLabel>
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                onChange={handleAvatar}
              />
            </div>

            <form onSubmit={handleSave} className="grid gap-3">
              <NMField label="Prenume" htmlFor="first-name">
                <NMInput
                  id="first-name"
                  value={first}
                  onChange={(e) => setFirstName(e.target.value)}
                />
              </NMField>
              <NMField label="Nume" htmlFor="last-name">
                <NMInput
                  id="last-name"
                  value={last}
                  onChange={(e) => setLastName(e.target.value)}
                />
              </NMField>
              <NMField label="Email" htmlFor="profile-email">
                <NMInput
                  id="profile-email"
                  type="email"
                  value={email}
                  disabled
                  readOnly
                />
                <p className="mt-1 font-mono text-xs text-faint">
                  Emailul este contul de autentificare și nu se schimbă de aici.
                </p>
              </NMField>
              <NMField label="Telefon" htmlFor="profile-phone">
                <NMInput
                  id="profile-phone"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="0722 123 456"
                  value={phoneValue}
                  onChange={(e) => setPhone(formatRoPhone(e.target.value))}
                />
              </NMField>
              <div>
                {/* Matches the Asistent form's save: sm, content-width. */}
                <NMButton
                  type="submit"
                  size="sm"
                  disabled={pending || !dirty}
                  className="w-fit"
                >
                  Salvează
                </NMButton>
              </div>
            </form>
          </section>

          <ParafaSection />
          <MyCertificateSection />
        </NMTabsContent>

        <NMTabsContent
          value="preferinte"
          className="flex flex-col gap-6 p-8 pt-6 [&>section:first-of-type]:border-t-0 [&>section:first-of-type]:pt-0"
        >
          <section className="grid max-w-xl gap-4 border-t border-border-muted pt-6">
            <div className="grid gap-2">
              <NMLabel>Temă</NMLabel>
              <ThemeToggle />
            </div>
            <div className="grid gap-2">
              <NMLabel>Limbă</NMLabel>
              <LanguageToggle />
            </div>
            <div className="grid gap-2">
              <NMLabel>Sfaturi contextuale</NMLabel>
              <TooltipToggle />
            </div>
          </section>
        </NMTabsContent>

        {/* Half width: the channel matrix is a narrow table of switches, and
            letting it run the full page would strand the columns far from
            their row labels. */}
        <NMTabsContent
          value="notificari"
          className="flex w-1/2 flex-col gap-6 p-8 pt-6"
        >
          {notifications ? (
            <NotificationPrefsForm
              initial={notifications.prefs}
              isPhysician={notifications.isPhysician}
            />
          ) : (
            <p className="font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
              Se încarcă…
            </p>
          )}
        </NMTabsContent>

        {assistant && (
          <NMTabsContent
            value="asistent"
            className="flex flex-col gap-6 p-8 pt-6"
          >
            <AssistantSettings config={assistant} />
          </NMTabsContent>
        )}

        {billing && (
          <NMTabsContent value="cont" className="flex flex-col gap-6 p-8 pt-6">
            <BillingSettings snapshot={billing} />
            {/* Export before delete: a doctor about to close their account should
              be able to take the practice's records with them (GDPR art. 20).
              The button is deliberately inert for now — a disabled control
              that says why beats one that silently does nothing. */}
            <section className="grid max-w-xl gap-3 border-t border-border-muted pt-6">
              <div className="grid gap-1">
                <NMLabel>Exportă datele organizației</NMLabel>
                <p className="text-sm text-muted-foreground">
                  Descarcă un fișier CSV cu datele cabinetului — pacienți,
                  programări, consultații confirmate și facturi. Exportul
                  conține date medicale: păstrați-l criptat și nu îl transmiteți
                  pe canale nesecurizate.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <NMButton
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="w-fit"
                  disabled
                >
                  <Download aria-hidden />
                  Descarcă CSV
                </NMButton>
                <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                  Disponibil în curând
                </span>
              </div>
            </section>

            <section className="grid max-w-xl gap-3 border-t border-border-muted pt-6">
              <div className="grid gap-1">
                <NMLabel>Ștergerea contului</NMLabel>
                <p className="text-sm text-muted-foreground">
                  Contul dumneavoastră și accesul la toate cabinetele se pierd
                  definitiv. Acțiunea nu poate fi anulată — exportați mai întâi
                  datele de care aveți nevoie. Fișele pacienților rămân la
                  cabinet, ca parte a evidenței medicale.
                </p>
              </div>
              <div>
                <NMDialog
                  open={deleteOpen}
                  onOpenChange={(open) => {
                    setDeleteOpen(open);
                    if (!open) setDeleteConfirm("");
                  }}
                >
                  <NMDialogTrigger asChild>
                    {/* Same dimensions as the Salvează above it. */}
                    <NMButton
                      type="button"
                      variant="danger"
                      size="sm"
                      className="w-fit"
                    >
                      Șterge cont
                    </NMButton>
                  </NMDialogTrigger>
                  <NMDialogContent>
                    <NMDialogHeader>
                      <NMDialogTitle>Ștergeți contul definitiv?</NMDialogTitle>
                      <NMDialogDescription>
                        Contul și accesul la toate cabinetele se pierd
                        definitiv. Acțiunea nu poate fi anulată.
                      </NMDialogDescription>
                    </NMDialogHeader>
                    <div className="grid gap-4">
                      <NMField
                        label='Scrieți "ȘTERGE" pentru a confirma'
                        htmlFor="delete-confirm"
                      >
                        <NMInput
                          id="delete-confirm"
                          value={deleteConfirm}
                          onChange={(e) => setDeleteConfirm(e.target.value)}
                          placeholder="ȘTERGE"
                        />
                      </NMField>
                      <NMDialogFooter>
                        <NMButton
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={pending}
                          onClick={() => setDeleteOpen(false)}
                        >
                          Anulează
                        </NMButton>
                        <NMButton
                          type="button"
                          variant="danger"
                          size="sm"
                          disabled={pending || deleteConfirm !== "ȘTERGE"}
                          onClick={handleDelete}
                        >
                          Șterge contul definitiv
                        </NMButton>
                      </NMDialogFooter>
                    </div>
                  </NMDialogContent>
                </NMDialog>
              </div>
            </section>
          </NMTabsContent>
        )}
      </NMTabs>
    </main>
  );
}
