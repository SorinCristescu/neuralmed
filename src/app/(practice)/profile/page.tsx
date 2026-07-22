"use client";

import * as React from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useUser } from "@clerk/nextjs";

import { useReportBreadcrumbTab } from "@/components/features/nav/breadcrumb-tabs";
import { readClerkError } from "@/components/features/org/create-cabinet-form";
import {
  LanguageToggle,
  ThemeToggle,
} from "@/components/features/user/preferences";
import { NMButton } from "@/components/nm/button";
import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogHeader,
  NMDialogTitle,
  NMDialogTrigger,
} from "@/components/nm/dialog";
import { NMField, NMInput, NMLabel } from "@/components/nm/input";
import {
  NMTabs,
  NMTabsContent,
  NMTabsList,
  NMTabsTrigger,
} from "@/components/nm/tabs";
import { VoicePreference } from "@/features/assistant/components/VoicePreference";
import { notify } from "@/lib/toast";

const TAB_LABELS: Record<string, string> = {
  "date-personale": "Date personale",
  preferinte: "Preferințe",
};

// Profil personal — flat content sections, custom NM UI, no Clerk sheets.
export default function ProfilePage() {
  const { isLoaded, user } = useUser();
  const router = useRouter();

  const [tab, setTab] = React.useState("date-personale");
  const [firstName, setFirstName] = React.useState<string | null>(null);
  const [lastName, setLastName] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const [deleteConfirm, setDeleteConfirm] = React.useState("");
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const avatarInputRef = React.useRef<HTMLInputElement>(null);

  useReportBreadcrumbTab(TAB_LABELS[tab] ?? null);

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

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!user || pending) return;
    setPending(true);
    try {
      await user.update({ firstName: first, lastName: last });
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
        <div className="sticky top-0 z-10 bg-background px-8 pt-6">
          <NMTabsList>
            <NMTabsTrigger value="date-personale">Date personale</NMTabsTrigger>
            <NMTabsTrigger value="preferinte">Preferințe</NMTabsTrigger>
          </NMTabsList>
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
              <div>
                <NMButton type="submit" disabled={pending}>
                  Salvează
                </NMButton>
              </div>
            </form>
          </section>

          <section className="grid max-w-xl gap-4 border-t border-border-muted pt-6">
            <div>
              <NMDialog
                open={deleteOpen}
                onOpenChange={(open) => {
                  setDeleteOpen(open);
                  if (!open) setDeleteConfirm("");
                }}
              >
                <NMDialogTrigger asChild>
                  <NMButton type="button" variant="danger">
                    Șterge cont
                  </NMButton>
                </NMDialogTrigger>
                <NMDialogContent>
                  <NMDialogHeader>
                    <NMDialogTitle>Ștergeți contul definitiv?</NMDialogTitle>
                    <NMDialogDescription>
                      Contul și accesul la toate cabinetele se pierd definitiv.
                      Acțiunea nu poate fi anulată.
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
                    <div className="flex justify-end gap-2">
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
                    </div>
                  </div>
                </NMDialogContent>
              </NMDialog>
            </div>
          </section>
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
          </section>

          {/* Assistant voice — self-hides for non-physicians. */}
          <section className="grid max-w-xl gap-4 border-t border-border-muted pt-6 empty:hidden">
            <VoicePreference />
          </section>
        </NMTabsContent>
      </NMTabs>
    </main>
  );
}
