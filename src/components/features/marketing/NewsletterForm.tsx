"use client";

import * as React from "react";
import Link from "next/link";

import { useLandingLang } from "@/components/features/landing/lang-store";
import { Bi } from "@/components/features/landing/primitives";
import { subscribeNewsletter } from "@/features/platform/server/newsletterActions";

// Email-only signup. Native validation for UX; the server re-validates.
export function NewsletterForm() {
  const lang = useLandingLang();
  const [state, setState] = React.useState<"open" | "busy" | "done" | "error">("open");
  const [message, setMessage] = React.useState("");

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setState("busy");
    const r = await subscribeNewsletter({
      email: String(fd.get("email") ?? ""),
      lang,
      website: String(fd.get("website") ?? "") || undefined,
    });
    if (!r.ok) {
      setMessage(r.message);
      setState("error");
      return;
    }
    setState("done");
  }

  if (state === "done") {
    return (
      <p role="status" className="font-mono text-[13px] text-(--lp-primary)">
        <Bi
          ro="Gata — ești pe listă. Un email pe lună, fără spam."
          en="Done — you're on the list. One email a month, no spam."
        />
      </p>
    );
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-2">
      <div className="flex">
        <label htmlFor="nl-email" className="sr-only">
          Email
        </label>
        <input
          id="nl-email"
          name="email"
          type="email"
          required
          autoComplete="email"
          placeholder={lang === "ro" ? "nume@cabinet.ro" : "name@practice.com"}
          className="h-12 min-w-0 flex-1 border border-(--lp-line) bg-(--lp-surface) px-4 font-mono text-sm text-(--lp-ink) outline-[#005fcc] placeholder:text-(--lp-faint)"
        />
        <button
          type="submit"
          disabled={state === "busy"}
          className="h-12 cursor-pointer bg-(--lp-primary) px-5 font-mono text-xs font-medium uppercase tracking-[0.04em] text-white transition-colors hover:bg-(--lp-primary-hover) disabled:opacity-60"
        >
          <Bi ro="Abonează-mă" en="Subscribe" />
        </button>
      </div>
      {/* Honeypot — invisible to humans, irresistible to bots. */}
      <div aria-hidden className="absolute left-[-9999px] h-0 w-0 overflow-hidden">
        <label htmlFor="nl-website">Website</label>
        <input id="nl-website" name="website" tabIndex={-1} autoComplete="off" />
      </div>
      {state === "error" && (
        <p role="alert" className="font-mono text-xs uppercase tracking-[0.04em] text-destructive">
          {message}
        </p>
      )}
      <p className="font-mono text-[11px] leading-relaxed text-(--lp-faint)">
        <Bi
          ro="Noutăți despre produs, o dată pe lună. Te dezabonezi oricând, dintr-un click."
          en="Product news, once a month. Unsubscribe any time, with one click."
        />{" "}
        <Link href="/confidentialitate" className="underline underline-offset-4">
          <Bi ro="Politica de confidențialitate" en="Privacy policy" />
        </Link>
      </p>
    </form>
  );
}
