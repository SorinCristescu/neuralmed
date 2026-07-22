"use client";

import * as React from "react";

import { requestDemo } from "@/features/platform/server/demoActions";
import { NMButton } from "@/components/nm/button";
import { NMInput, NMLabel, NMTextarea } from "@/components/nm/input";

// Public demo-request form (TASK-116). The `website` field is a honeypot —
// visually hidden, ignored by humans, filled by bots.

export function DemoRequestForm() {
  const [state, setState] = React.useState<"open" | "busy" | "done" | "error">(
    "open",
  );
  const [error, setError] = React.useState("");
  const [form, setForm] = React.useState({
    practiceName: "",
    contactName: "",
    email: "",
    phone: "",
    preferredWindow: "",
    message: "",
    website: "",
  });

  if (state === "done") {
    return (
      <div className="border border-border-muted bg-card p-6">
        <p className="text-sm text-foreground">
          Cererea a fost trimisă. Vă contactăm pe email pentru confirmarea
          orei — de regulă în aceeași zi lucrătoare.
        </p>
      </div>
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (state === "busy") return;
    setState("busy");
    setError("");
    const result = await requestDemo({
      practiceName: form.practiceName,
      contactName: form.contactName,
      email: form.email,
      phone: form.phone || undefined,
      preferredWindow: form.preferredWindow || undefined,
      message: form.message || undefined,
      website: form.website || undefined,
    });
    if (!result.ok) {
      setError(result.message);
      setState("error");
      return;
    }
    setState("done");
  }

  const set =
    (k: string) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm({ ...form, [k]: e.target.value });

  return (
    <form onSubmit={handleSubmit} className="grid gap-4">
      <div className="grid gap-1">
        <NMLabel htmlFor="demo-practice">Numele cabinetului / clinicii</NMLabel>
        <NMInput id="demo-practice" value={form.practiceName} onChange={set("practiceName")} required />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1">
          <NMLabel htmlFor="demo-name">Persoana de contact</NMLabel>
          <NMInput id="demo-name" value={form.contactName} onChange={set("contactName")} required />
        </div>
        <div className="grid gap-1">
          <NMLabel htmlFor="demo-email">Email</NMLabel>
          <NMInput id="demo-email" type="email" value={form.email} onChange={set("email")} required />
        </div>
        <div className="grid gap-1">
          <NMLabel htmlFor="demo-phone">Telefon (opțional)</NMLabel>
          <NMInput id="demo-phone" value={form.phone} onChange={set("phone")} />
        </div>
        <div className="grid gap-1">
          <NMLabel htmlFor="demo-window">Interval preferat</NMLabel>
          <NMInput
            id="demo-window"
            value={form.preferredWindow}
            onChange={set("preferredWindow")}
            placeholder="ex.: marți sau joi, după 14:00"
          />
        </div>
      </div>
      <div className="grid gap-1">
        <NMLabel htmlFor="demo-message">Ce v-ar interesa să vedeți? (opțional)</NMLabel>
        <NMTextarea id="demo-message" rows={3} value={form.message} onChange={set("message")} />
      </div>
      {/* Honeypot — invisible to humans, irresistible to bots. */}
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label htmlFor="demo-website">Website</label>
        <input
          id="demo-website"
          tabIndex={-1}
          autoComplete="off"
          value={form.website}
          onChange={set("website")}
        />
      </div>
      {error && <p className="text-sm text-warning">{error}</p>}
      <div>
        <NMButton type="submit" disabled={state === "busy"}>
          {state === "busy" ? "Se trimite…" : "Trimite cererea"}
        </NMButton>
      </div>
    </form>
  );
}
