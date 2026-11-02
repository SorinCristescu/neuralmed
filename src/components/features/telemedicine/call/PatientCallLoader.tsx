"use client";

import dynamic from "next/dynamic";

import type { PatientCallProps } from "./PatientCall";

// The call runs only in the browser (docs.whereby.com, «Whereby in Next.js»):
// no server pre-render of the camera, the media streams or the SDK.
const PatientCall = dynamic(() => import("./PatientCall"), {
  ssr: false,
  loading: () => <p className="font-mono text-xs text-muted-foreground">Se pregătește camera…</p>,
});

export function PatientCallLoader(props: PatientCallProps) {
  return <PatientCall {...props} />;
}
