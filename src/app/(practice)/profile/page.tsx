"use client";

import * as React from "react";
import { Download } from "lucide-react";

import { useReportBreadcrumbTrail } from "@/components/features/nav/breadcrumb-tabs";
import { readClerkError } from "@/components/features/org/create-cabinet-form";
import {
  PersonalDetailsSection,
  PreferencesSection,
  SignOutButton,
} from "@/components/features/user/ProfileSections";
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
import { Hint } from "@/components/ui/hint";
import { getMyAssistantConfig } from "@/features/assistant/server/configActions";
import { getMyNotificationPrefs } from "@/features/notifications/server/prefsActions";
import { getBillingSnapshot } from "@/features/billing/server/actions";
import { getMyAccountRights } from "@/features/accounts/server/account-rights";
import type { AccountRights } from "@/lib/auth/capabilities";
import {
  NMTabs,
  NMTabsContent,
  NMTabsList,
  NMTabsTrigger,
} from "@/components/nm/tabs";
import { useUserView } from "@/lib/identity-view";
import { PROFILE_TABS } from "@/lib/nav/tabs";
import { useUrlTab } from "@/lib/url-tab";
import { notify } from "@/lib/toast";

const TAB_LABELS: Record<string, string> = PROFILE_TABS;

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
  // Clerk in the real app; the active persona in the demo deployment.
  const { isLoaded, user } = useUserView();

  const [pending, setPending] = React.useState(false);
  const [deleteConfirm, setDeleteConfirm] = React.useState("");
  const [deleteOpen, setDeleteOpen] = React.useState(false);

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

  // Who may export the cabinet's data and delete their own account (#171).
  const [rights, setRights] = React.useState<AccountRights | null>(null);
  React.useEffect(() => {
    let live = true;
    void getMyAccountRights()
      .then((r) => live && setRights(r))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  // /profile?tab=… opens a tab (the assistant's navigation, help links). The
  // assistant and account tabs exist only once their data says so, so a link
  // to them lands on the default until then.
  const [tab, setTab] = useUrlTab(
    [
      "date-personale",
      "preferinte",
      "notificari",
      ...(assistant ? (["asistent"] as const) : []),
      ...(billing ? (["cont"] as const) : []),
    ],
    "date-personale",
  );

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
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <NMTabs
        value={tab}
        onValueChange={setTab}
        className="flex min-h-0 flex-1 flex-col"
      >
        <div className="flex shrink-0 items-center justify-between gap-4 bg-background px-8 pt-6">
          <NMTabsList>
            <NMTabsTrigger
              value="date-personale"
              data-doc="tab-date-personale"
              hint="Numele, fotografia, telefonul și, pentru medic, parafa și certificatul"
            >
              Date personale
            </NMTabsTrigger>
            <NMTabsTrigger value="preferinte" data-doc="tab-preferinte" hint="Tema, limba și sfaturile contextuale">
              Preferințe
            </NMTabsTrigger>
            {/* Unconditional: every member has notification prefs, and a tab
                that appeared a beat late would be worse than one that waits. */}
            <NMTabsTrigger
              value="notificari"
              data-doc="tab-notificari"
              hint="Ce vă anunță aplicația, pe ce canal, și sunetul de amintire"
            >
              Notificări
            </NMTabsTrigger>
            {assistant && (
              <NMTabsTrigger
                value="asistent"
                data-doc="tab-asistent"
                hint="Numele, vocea și felul în care vă răspunde asistentul"
              >
                Asistent AI
              </NMTabsTrigger>
            )}
            {billing && (
              <NMTabsTrigger value="cont" data-doc="tab-cont" hint="Abonamentul cabinetului și exportul datelor">
                Contul meu
              </NMTabsTrigger>
            )}
          </NMTabsList>
          <SignOutButton />
        </div>
        {/* Only what is under the tab bar scrolls; the bar stays put. */}
        <div className="relative flex min-h-0 flex-1 flex-col overflow-y-auto">

          <NMTabsContent
            value="date-personale"
            className="flex flex-col gap-6 p-8 pt-6 [&>section:first-of-type]:border-t-0 [&>section:first-of-type]:pt-0"
          >
            <PersonalDetailsSection />

            <ParafaSection />
            <MyCertificateSection />
            {/* Every member may delete their own account, except the titular (#171). */}
            {rights && (
              <section className="grid max-w-xl gap-3 border-t border-border-muted pt-6">
                <div className="grid gap-1">
                  <NMLabel>Ștergerea contului</NMLabel>
                  {rights.deleteOwnAccount ? (
                    <p className="text-sm text-muted-foreground">
                      Contul dumneavoastră și accesul la toate cabinetele se pierd
                      definitiv. Acțiunea nu poate fi anulată. Fișele pacienților
                      rămân la cabinet, ca parte a evidenței medicale.
                    </p>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      Sunteți titularul cabinetului: contul dumneavoastră se
                      închide odată cu cabinetul. Pentru închiderea cabinetului,
                      scrieți-ne la{" "}
                      <Hint text="Scrieți-ne un email despre închiderea cabinetului">
                        <a href="mailto:office@neuralmed.io" className="underline underline-offset-4">
                          office@neuralmed.io
                        </a>
                      </Hint>
                      . Exportați mai întâi datele de care aveți nevoie.
                    </p>
                  )}
                </div>
                {rights.deleteOwnAccount && (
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
                          hint="Contul și accesul la toate cabinetele se pierd; vi se cere confirmarea"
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
                          <NMDialogFooter closeSize="sm" closeDisabled={pending}>
                            <NMButton
                              type="button"
                              variant="danger"
                              size="sm"
                              disabled={pending || deleteConfirm !== "ȘTERGE"}
                              onClick={handleDelete}
                              hint="Definitiv; fișele pacienților rămân la cabinet"
                              disabledHint={pending ? "Se șterge…" : "Scrieți întâi ȘTERGE, cu majuscule"}
                            >
                              Șterge contul definitiv
                            </NMButton>
                          </NMDialogFooter>
                        </div>
                      </NMDialogContent>
                    </NMDialog>
                  </div>
                )}
              </section>
            )}
          </NMTabsContent>

          <NMTabsContent
            value="preferinte"
            className="flex flex-col gap-6 p-8 pt-6 [&>section:first-of-type]:border-t-0 [&>section:first-of-type]:pt-0"
          >
            <PreferencesSection />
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
                canMessage={notifications.canMessage}
                seesForms={notifications.seesForms}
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
              {/* Exporting the cabinet's data is the titular's (#171): they can
                take the practice's records with them before closing it (GDPR
                art. 20).
                The button is deliberately inert for now — a disabled control
                that says why beats one that silently does nothing. */}
              {rights?.exportData ? (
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
                      disabledHint="Exportul va fi disponibil în curând"
                    >
                      <Download aria-hidden />
                      Descarcă CSV
                    </NMButton>
                    <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                      Disponibil în curând
                    </span>
                  </div>
                </section>
              ) : (
                <p className="max-w-xl border-t border-border-muted pt-6 text-sm text-muted-foreground">
                  Exportul datelor cabinetului îl face titularul contului.
                </p>
              )}

            </NMTabsContent>
          )}
        </div>
      </NMTabs>
    </main>
  );
}
