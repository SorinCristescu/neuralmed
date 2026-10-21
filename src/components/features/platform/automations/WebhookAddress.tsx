"use client";

import * as React from "react";

import { NMButton } from "@/components/nm/button";
import { getWebhookInfo } from "@/features/workflows/server/workflowActions";
import { notify } from "@/lib/toast";

// The Webhook node's address and signing secret (step 13). Fetched when the
// panel opens; the secret stays hidden until asked for.
export function WebhookAddress({ workflowId, nodeId }: { workflowId: string; nodeId: string }) {
  const [info, setInfo] = React.useState<{ url: string; secret: string } | { error: string } | null>(null);
  const [showSecret, setShowSecret] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    void getWebhookInfo(workflowId, nodeId)
      .then((r) => live && setInfo(r.ok ? { url: r.url, secret: r.secret } : { error: r.message }))
      .catch(() => live && setInfo({ error: "Adresa nu a putut fi încărcată." }));
    return () => {
      live = false;
    };
  }, [workflowId, nodeId]);

  async function copy(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      notify.success(`${what} a fost copiat.`);
    } catch {
      notify.error("Nu am putut copia. Selectați textul manual.");
    }
  }

  if (!info) return <p className="font-mono text-[11px] text-muted-foreground">Se încarcă…</p>;
  if ("error" in info) return <p className="font-mono text-[11px] text-destructive">{info.error}</p>;
  return (
    <div className="grid gap-2">
      <p className="break-all border border-border-muted bg-surface-card p-2 font-mono text-[11px]">{info.url}</p>
      <div className="flex flex-wrap gap-2">
        <NMButton type="button" variant="ghost" size="sm" onClick={() => void copy(info.url, "Adresa")}>
          Copiază adresa
        </NMButton>
        <NMButton type="button" variant="ghost" size="sm" onClick={() => setShowSecret((v) => !v)}>
          {showSecret ? "Ascunde secretul" : "Arată secretul"}
        </NMButton>
        {showSecret && (
          <NMButton type="button" variant="ghost" size="sm" onClick={() => void copy(info.secret, "Secretul")}>
            Copiază secretul
          </NMButton>
        )}
      </div>
      {showSecret && <p className="break-all font-mono text-[11px] text-muted-foreground">{info.secret}</p>}
    </div>
  );
}
