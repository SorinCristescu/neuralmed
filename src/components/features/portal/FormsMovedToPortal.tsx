import Link from "next/link";

import { nmButtonVariants } from "@/components/nm/button";

// What an old forms link shows once patient accounts are on (#88): the forms
// are filled in the patient portal now. Sign-in is a code by e-mail; the
// account sees the forms of the patient and of the people in their care.

export function FormsMovedToPortal({ href }: { href: string }) {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-xl flex-col justify-center p-6">
      <div className="grid gap-4" data-doc="formulare-mutate-in-portal">
        <h1 className="font-mono text-sm font-medium uppercase tracking-[0.04em]">Formularele sunt în portal</h1>
        <p className="text-sm text-muted-foreground">
          Formularele se completează acum în portalul pacientului. Intrați cu adresa de email la care ați primit mesajul
          și cu codul primit pe email, fără parolă.
        </p>
        <Link href={href} className={nmButtonVariants({})}>
          Deschideți portalul
        </Link>
        <p className="text-xs text-muted-foreground">La cabinet, recepția vă poate da tableta, ca înainte.</p>
      </div>
    </main>
  );
}
