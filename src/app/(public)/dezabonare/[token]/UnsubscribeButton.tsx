"use client";

import * as React from "react";

import { NMButton } from "@/components/nm/button";

import { confirmUnsubscribe } from "./actions";

export function UnsubscribeButton({ token }: { token: string }) {
  const [state, setState] = React.useState<"idle" | "pending" | "done" | "error">("idle");

  async function go() {
    setState("pending");
    try {
      setState((await confirmUnsubscribe(token)).ok ? "done" : "error");
    } catch {
      setState("error");
    }
  }

  if (state === "done") {
    return (
      <p role="status" className="border border-success bg-success-soft p-3 text-sm">
        Gata: nu vă mai trimitem aceste e-mailuri.
      </p>
    );
  }
  return (
    <div className="grid gap-2">
      <NMButton type="button" onClick={() => void go()} disabled={state === "pending"}>
        {state === "pending" ? "Se salvează…" : "Dezabonează-mă"}
      </NMButton>
      {state === "error" && (
        <p role="alert" className="text-sm text-destructive">
          Nu am putut salva. Încercați din nou sau scrieți-ne la contact@neuralmed.ro.
        </p>
      )}
    </div>
  );
}
