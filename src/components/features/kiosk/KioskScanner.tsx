"use client";

import * as React from "react";
import jsQR from "jsqr";

import { NMButton } from "@/components/nm/button";

// «Scanează codul» (plan Pas 6): the tablet's camera reads the QR the patient
// shows (from the e-mail, or the one the front desk put on screen) and hands
// the text up. It decides nothing: the server checks the code (scan.ts).
//
// The FRONT camera: the tablet faces the patient, who holds the phone up to
// it. BarcodeDetector where the browser has it (Chrome on Android), jsQR on
// the others (Safari on iPad has no BarcodeDetector).
//
// Nothing is kept: no frame is stored or sent, the stream stops on unmount.

const SCAN_EVERY_MS = 200;
const MAX_WIDTH = 640;

type Detector = { detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]> };
type DetectorCtor = new (opts: { formats: string[] }) => Detector;

export function KioskScanner({
  onScanned,
  onCancel,
}: {
  onScanned: (text: string) => void;
  onCancel: () => void;
}) {
  const videoRef = React.useRef<HTMLVideoElement>(null);
  const onScannedRef = React.useRef(onScanned);
  // Mounted only after a tap (never server-rendered), so navigator exists.
  const [error, setError] = React.useState<string | null>(() =>
    typeof navigator.mediaDevices?.getUserMedia === "function"
      ? null
      : "Această tabletă nu permite folosirea camerei în browser.",
  );

  React.useEffect(() => {
    onScannedRef.current = onScanned;
  }, [onScanned]);

  React.useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const Ctor = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
    const detector = Ctor ? new Ctor({ formats: ["qr_code"] }) : null;

    async function read(video: HTMLVideoElement): Promise<string | null> {
      if (detector) {
        try {
          return (await detector.detect(video))[0]?.rawValue ?? null;
        } catch {
          return null;
        }
      }
      if (!ctx || !video.videoWidth) return null;
      const scale = Math.min(1, MAX_WIDTH / video.videoWidth);
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
      return jsQR(image.data, image.width, image.height)?.data ?? null;
    }

    async function tick() {
      if (stopped) return;
      const video = videoRef.current;
      if (video && video.readyState >= 2) {
        const text = await read(video);
        if (text && !stopped) {
          stopped = true;
          onScannedRef.current(text);
          return;
        }
      }
      timer = setTimeout(tick, SCAN_EVERY_MS);
    }

    if (typeof navigator.mediaDevices?.getUserMedia !== "function") return;
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "user" }, audio: false })
      .then((s) => {
        if (stopped) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        const video = videoRef.current;
        if (video) {
          video.srcObject = s;
          void video.play().catch(() => {});
        }
        void tick();
      })
      .catch(() =>
        setError(
          "Camera nu poate fi folosită. Permiteți accesul la cameră pentru această pagină, în setările browserului.",
        ),
      );

    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div className="grid gap-4">
      {error ? (
        <p role="alert" className="text-sm text-warning">
          {error}
        </p>
      ) : (
        <>
          <video
            ref={videoRef}
            muted
            playsInline
            aria-label="Camera tabletei"
            // Mirrored, like a mirror: the patient lines the phone up naturally.
            className="aspect-[4/3] w-full -scale-x-100 border border-border-muted bg-black object-cover"
          />
          <p className="text-sm text-muted-foreground">
            Țineți codul QR în fața camerei tabletei.
          </p>
        </>
      )}
      <NMButton type="button" variant="ghost" onClick={onCancel}>
        Anulează
      </NMButton>
    </div>
  );
}
