"use client";

import * as React from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useClerk } from "@clerk/nextjs";
import { LogOut } from "lucide-react";

import { readClerkError } from "@/components/features/org/create-cabinet-form";
import { ThemeToggle, TooltipToggle } from "@/components/features/user/preferences";
import { NMButton } from "@/components/nm/button";
import { NMField, NMInput, NMLabel } from "@/components/nm/input";
import { Hint } from "@/components/ui/hint";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { formatRoPhone, isValidRoPhone } from "@/features/platform/demoSchema";
import { useUserView } from "@/lib/identity-view";
import { notify } from "@/lib/toast";

// Profile pieces shared by Profil (practice) and Platformă → Profil: the
// person's own Clerk account, the same wherever they open it.

// Photo, name, email (read-only) and contact phone.
export function PersonalDetailsSection() {
  // Clerk in the real app; the active persona in the demo deployment.
  const { user } = useUserView();
  const router = useRouter();
  const [firstName, setFirstName] = React.useState<string | null>(null);
  const [lastName, setLastName] = React.useState<string | null>(null);
  const [phone, setPhone] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const avatarInputRef = React.useRef<HTMLInputElement>(null);

  if (!user) return null;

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

  return (
    <section className="grid max-w-xl gap-4 border-t border-border-muted pt-6">
      <div className="flex items-center gap-4">
        <Hint text="Încărcați o fotografie nouă de profil" side="right">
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
        </Hint>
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
            hint="Numele și telefonul se actualizează în toate cabinetele"
            disabledHint={pending ? "Se salvează…" : "Nu ați schimbat nimic încă"}
          >
            Salvează
          </NMButton>
        </div>
      </form>
    </section>
  );
}

// Theme and contextual hints. The app is Romanian only (#167).
export function PreferencesSection() {
  return (
    <section className="grid max-w-xl gap-4 border-t border-border-muted pt-6">
      <div className="grid gap-2">
        <NMLabel>Temă</NMLabel>
        <ThemeToggle />
      </div>
      <div className="grid gap-2">
        <NMLabel>Sfaturi contextuale</NMLabel>
        <TooltipToggle />
      </div>
    </section>
  );
}

export function SignOutButton() {
  const { signOut } = useClerk();
  return (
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
  );
}
