"use client";

import * as React from "react";

import { getPushPublicKey } from "@/features/notifications/server/actions";
import { NMButton } from "@/components/nm/button";
import { NMLabel } from "@/components/nm/input";
import { notify } from "@/lib/toast";

// Whether THIS DEVICE is enrolled for Web Push, for one audience: a cabinet
// member (Profil → Notificări) or platform staff (Platformă → Profil). A
// browser holds ONE push subscription, so both audiences may share it:
// `enrolment` says where this audience records it, and `releaseBrowser`
// whether turning it off also cancels the browser's own subscription.

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export type PushEnrolment = {
  /** Is this browser subscription recorded for this audience? */
  isEnrolled: (endpoint: string) => Promise<boolean>;
  enrol: (sub: { endpoint: string; p256dh: string; auth: string }) => Promise<{ ok: boolean }>;
  withdraw: (endpoint: string) => Promise<unknown>;
  releaseBrowser: boolean;
  /** The service worker this audience uses; the cabinet app's /sw.js at / by default. The patient portal has its own (#89). */
  serviceWorker?: { url: string; scope: string };
};

export function PushDeviceToggle({
  enrolment,
  description,
}: {
  enrolment: PushEnrolment;
  description: string;
}) {
  const [state, setState] = React.useState<
    "loading" | "unsupported" | "unavailable" | "on" | "off"
  >("loading");
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    void (async () => {
      if (
        typeof window === "undefined" ||
        !("serviceWorker" in navigator) ||
        !("PushManager" in window)
      ) {
        if (live) setState("unsupported");
        return;
      }
      const { key } = await getPushPublicKey();
      if (!live) return;
      if (!key) {
        setState("unavailable"); // push not configured server-side
        return;
      }
      const reg = await navigator.serviceWorker.getRegistration(enrolment.serviceWorker?.scope);
      const sub = await reg?.pushManager.getSubscription();
      const on = !!sub && (await enrolment.isEnrolled(sub.endpoint));
      if (live) setState(on ? "on" : "off");
    })();
    return () => {
      live = false;
    };
  }, [enrolment]);

  const enable = async () => {
    setBusy(true);
    try {
      const { key } = await getPushPublicKey();
      if (!key) return;
      const sw = enrolment.serviceWorker ?? { url: "/sw.js", scope: "/" };
      const reg = await navigator.serviceWorker.register(sw.url, { scope: sw.scope });
      await navigator.serviceWorker.ready;
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        notify.error("Permisiunea pentru notificări a fost refuzată.");
        return;
      }
      // Reuse the browser's subscription when the other audience made one.
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(key),
        }));
      const json = sub.toJSON();
      const res = await enrolment.enrol({
        endpoint: sub.endpoint,
        p256dh: json.keys?.p256dh ?? "",
        auth: json.keys?.auth ?? "",
      });
      if (res.ok) {
        setState("on");
        notify.success("Notificările sunt active pe acest dispozitiv.");
      }
    } catch {
      notify.error("Notificările nu au putut fi activate.");
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration(enrolment.serviceWorker?.scope);
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await enrolment.withdraw(sub.endpoint);
        if (enrolment.releaseBrowser) await sub.unsubscribe();
      }
      setState("off");
    } finally {
      setBusy(false);
    }
  };

  if (state === "loading" || state === "unsupported" || state === "unavailable") {
    return null;
  }

  return (
    <section className="grid gap-3">
      <div className="grid gap-1">
        <NMLabel>Notificări push pe acest dispozitiv</NMLabel>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      <NMButton
        type="button"
        variant="ghost"
        size="sm"
        className="w-fit"
        disabled={busy}
        onClick={state === "on" ? disable : enable}
      >
        {state === "on"
          ? "Dezactivează pe acest dispozitiv"
          : "Activează pe acest dispozitiv"}
      </NMButton>
    </section>
  );
}
